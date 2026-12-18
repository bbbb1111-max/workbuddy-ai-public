const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

/**
 * Pure Node.js generator for crisp 256x256 WorkBuddy PNG & multi-frame Windows ICO.
 * Zero external dependencies.
 */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function roundedRectSdf(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    r
  );
}

function renderIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4);

  function blend(idx, r, g, b, a) {
    const srcA = Math.max(0, Math.min(1, a));
    const dstA = buf[idx + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA <= 0) return;
    buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
    buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
    buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
    buf[idx + 3] = Math.round(outA * 255);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const idx = (y * size + x) * 4;

      // 1. Outer charcoal squircle badge
      const outer = roundedRectSdf(u, v, 0.5, 0.5, 0.45, 0.45, 0.19);
      const outerAlpha = Math.max(0, Math.min(1, 0.5 - outer * size));
      if (outerAlpha > 0) {
        const grad = 22 + (1 - v) * 20;
        blend(idx, grad, grad, grad + 3, outerAlpha);
      }

      // Subtle rim highlight
      const rim = Math.abs(outer + 0.008) - 0.006;
      const rimAlpha = Math.max(0, Math.min(1, 0.5 - rim * size));
      if (rimAlpha > 0) {
        blend(idx, 255, 255, 255, rimAlpha * 0.14);
      }

      // 2. Robot head shell
      const head = roundedRectSdf(u, v, 0.5, 0.52, 0.27, 0.22, 0.11);
      const headAlpha = Math.max(0, Math.min(1, 0.5 - head * size));
      if (headAlpha > 0) {
        const g = 62 - (v - 0.3) * 45;
        blend(idx, g, g, g + 5, headAlpha);
      }

      // 3. Visor screen
      const visor = roundedRectSdf(u, v, 0.5, 0.53, 0.2, 0.135, 0.07);
      const visorAlpha = Math.max(0, Math.min(1, 0.5 - visor * size));
      if (visorAlpha > 0) {
        blend(idx, 16, 16, 20, visorAlpha);
      }

      // 4. Warm golden happy crescent eyes
      const leftEyeDist = Math.abs(Math.hypot(u - 0.415, (v - 0.545) * 1.2) - 0.042);
      const rightEyeDist = Math.abs(Math.hypot(u - 0.585, (v - 0.545) * 1.2) - 0.042);
      if (v < 0.55) {
        const le = Math.max(0, Math.min(1, 0.5 - (leftEyeDist - 0.016) * size));
        const re = Math.max(0, Math.min(1, 0.5 - (rightEyeDist - 0.016) * size));
        const eyeA = Math.max(le, re);
        if (eyeA > 0) {
          blend(idx, 251, 198, 92, eyeA);
        }
      }

      // 5. Little emerald accent dot on top antenna
      const dotDist = Math.hypot(u - 0.5, v - 0.22) - 0.036;
      const dotAlpha = Math.max(0, Math.min(1, 0.5 - dotDist * size));
      if (dotAlpha > 0) {
        blend(idx, 16, 185, 129, dotAlpha);
      }
    }
  }
  return buf;
}

function buildIcoFromPngs(pngBuffers, sizes) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(pngBuffers.length, 4);

  const entries = [];
  let offset = 6 + pngBuffers.length * 16;
  for (let i = 0; i < pngBuffers.length; i++) {
    const entry = Buffer.alloc(16);
    const sz = sizes[i] >= 256 ? 0 : sizes[i];
    entry[0] = sz;
    entry[1] = sz;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(pngBuffers[i].length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += pngBuffers[i].length;
  }

  return Buffer.concat([header, ...entries, ...pngBuffers]);
}

const outDir = path.resolve(__dirname, '../build');
fs.mkdirSync(outDir, { recursive: true });

const sizes = [32, 64, 128, 256];
const pngs = sizes.map((s) => encodePng(s, s, renderIconRgba(s)));

fs.writeFileSync(path.join(outDir, 'icon.png'), pngs[pngs.length - 1]);
fs.writeFileSync(path.join(outDir, 'icon.ico'), buildIcoFromPngs(pngs, sizes));
console.log('Generated build/icon.png and build/icon.ico successfully.');
