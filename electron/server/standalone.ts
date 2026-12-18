import { startWorkBuddyBackend } from './httpServer';

async function main() {
  const port = Number(process.env.WORKBUDDY_PORT) || 18789;
  const handle = await startWorkBuddyBackend({ preferredPort: port });
  console.log(`[WorkBuddy Backend] Running at ${handle.baseUrl}`);
  console.log(`[WorkBuddy Backend] SQLite DB: ${handle.db.dbPath}`);
  console.log(`[WorkBuddy Backend] Models JSON: ${handle.db.modelsJsonPath}`);
  console.log(`[WorkBuddy Backend] Artifacts Dir: ${handle.db.artifactsDir}`);

  const shutdown = async () => {
    await handle.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[WorkBuddy Backend] Failed to start:', err);
  process.exit(1);
});
