const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const readline = require('readline');

const rootDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';
const npxBin = isWin ? 'npx.cmd' : 'npx';
const electronBin = require('electron');

let electronProc = null;
let viteProc = null;
let tscWatchProc = null;
let shuttingDown = false;

function waitForUrl(url, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`等待 ${url} 超时`));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

function launchElectron() {
  if (shuttingDown) return;
  if (electronProc && !electronProc.killed) {
    electronProc.kill();
  }
  const env = { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5173' };
  delete env.ELECTRON_RUN_AS_NODE;

  console.log('\n[Dev] 正在启动 Electron 桌面端（前端 HMR 已连接 http://localhost:5173）...');
  electronProc = spawn(electronBin, ['.'], {
    cwd: rootDir,
    stdio: 'inherit',
    env,
  });

  electronProc.on('exit', (code) => {
    if (!shuttingDown) {
      console.log(`\n[Dev] Electron 已退出 (code=${code})。按 r + 回车重新拉起，或按 q + 回车退出开发环境。`);
    }
  });
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n[Dev] 正在清理开发进程...');
  if (electronProc && !electronProc.killed) electronProc.kill();
  if (viteProc && !viteProc.killed) viteProc.kill();
  if (tscWatchProc && !tscWatchProc.killed) tscWatchProc.kill();
  setTimeout(() => process.exit(0), 200);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

(async () => {
  console.log('[Dev] 1/3 预编译 Electron 后端与主进程 TypeScript...');
  await new Promise((resolve, reject) => {
    const build = spawn(npmBin, ['run', 'build:electron'], {
      cwd: rootDir,
      stdio: 'inherit',
      shell: isWin,
    });
    build.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`tsc failed (${code})`))));
  });

  console.log('[Dev] 2/3 启动 Vite 前端热更新 (5173) + 后端 TS 增量监听...');
  viteProc = spawn(npxBin, ['vite'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWin,
  });
  tscWatchProc = spawn(npxBin, ['tsc', '-p', 'tsconfig.node.json', '--watch', '--preserveWatchOutput'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWin,
  });

  await waitForUrl('http://localhost:5173');
  console.log('[Dev] 3/3 Vite 已就绪！');
  console.log('[Dev] 提示：改前端 src/ 自动热更新；改后端 electron/ 编译完毕后输入 r 回车秒重启 Electron；输入 q 回车退出。');

  launchElectron();

  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.on('line', (line) => {
      const cmd = line.trim().toLowerCase();
      if (cmd === 'r' || cmd === 'rs' || cmd === 'restart') {
        launchElectron();
      } else if (cmd === 'q' || cmd === 'quit' || cmd === 'exit') {
        rl.close();
        shutdown();
      }
    });
  }
})().catch((err) => {
  console.error('[Dev] 启动失败:', err);
  shutdown();
});
