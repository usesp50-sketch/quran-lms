import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, "build");
fs.mkdirSync(outDir, { recursive: true });

// ---------- PNG encoding ----------
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = crcTable[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // no filter
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

// ---------- Drawing ----------
const SIZE = 1024;
const BG = [20, 51, 43];
const BG_EDGE = [12, 35, 29];
const GOLD = [201, 168, 106];
const GOLD_DARK = [166, 134, 78];

function insideRoundedRect(x, y, left, top, right, bottom, radius) {
  if (x < left || x > right || y < top || y > bottom) return false;
  const cx = Math.min(Math.max(x, left + radius), right - radius);
  const cy = Math.min(Math.max(y, top + radius), bottom - radius);
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

function insideCircle(x, y, cx, cy, r) {
  return (x - cx) ** 2 + (y - cy) ** 2 <= r ** 2;
}

const starPoints = (() => {
  const cx = SIZE * 0.686;
  const cy = SIZE * 0.322;
  const outer = SIZE * 0.086;
  const inner = SIZE * 0.036;
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (-Math.PI / 2) + (i * Math.PI) / 5;
    pts.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return pts;
})();

function insidePolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function sample(x, y) {
  // Rounded forest-green tile with a hairline gold frame.
  const outer = insideRoundedRect(x, y, 34, 34, SIZE - 34, SIZE - 34, 218);
  if (!outer) return [BG[0], BG[1], BG[2], 0];
  const inner = insideRoundedRect(x, y, 52, 52, SIZE - 52, SIZE - 52, 200);
  let color = inner ? BG : GOLD_DARK;

  // Crescent: outer disc minus an offset disc.
  const moon = insideCircle(x, y, SIZE * 0.452, SIZE * 0.545, SIZE * 0.287) &&
    !insideCircle(x, y, SIZE * 0.58, SIZE * 0.448, SIZE * 0.254);
  if (moon) color = GOLD;

  // A small eight-point-ish star beside the crescent.
  if (insidePolygon(x, y, starPoints)) color = GOLD;

  return [color[0], color[1], color[2], 255];
}

function render(size) {
  const scale = size / SIZE;
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const px = (x + (sx + 0.5) / ss) / scale;
          const py = (y + (sy + 0.5) / ss) / scale;
          const c = sample(px, py);
          r += c[0];
          g += c[1];
          b += c[2];
          a += c[3];
        }
      }
      const n = ss * ss;
      const i = (y * size + x) * 4;
      rgba[i] = Math.round(r / n);
      rgba[i + 1] = Math.round(g / n);
      rgba[i + 2] = Math.round(b / n);
      rgba[i + 3] = Math.round(a / n);
    }
  }
  return rgba;
}

function downsample(source, sourceSize, targetSize) {
  const factor = sourceSize / targetSize;
  const out = Buffer.alloc(targetSize * targetSize * 4);
  for (let y = 0; y < targetSize; y += 1) {
    for (let x = 0; x < targetSize; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      for (let sy = 0; sy < factor; sy += 1) {
        for (let sx = 0; sx < factor; sx += 1) {
          const si = ((y * factor + sy) * sourceSize + (x * factor + sx)) * 4;
          r += source[si];
          g += source[si + 1];
          b += source[si + 2];
          a += source[si + 3];
          count += 1;
        }
      }
      const i = (y * targetSize + x) * 4;
      out[i] = Math.round(r / count);
      out[i + 1] = Math.round(g / count);
      out[i + 2] = Math.round(b / count);
      out[i + 3] = Math.round(a / count);
    }
  }
  return out;
}

const large = render(SIZE);
const png1024 = encodePng(SIZE, SIZE, large);
fs.writeFileSync(path.join(outDir, "icon.png"), png1024);

const png256 = encodePng(256, 256, downsample(large, SIZE, 256));
fs.writeFileSync(path.join(outDir, "icon-256.png"), png256);
fs.writeFileSync(path.join(outDir, "icon-512.png"), encodePng(512, 512, downsample(large, SIZE, 512)));

// ---------- ICO with a single 256x256 PNG entry ----------
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // icon type
header.writeUInt16LE(1, 4); // one image

const entry = Buffer.alloc(16);
entry[0] = 0; // width 256
entry[1] = 0; // height 256
entry[2] = 0; // palette
entry[3] = 0; // reserved
entry.writeUInt16LE(1, 4); // color planes
entry.writeUInt16LE(32, 6); // bits per pixel
entry.writeUInt32LE(png256.length, 8);
entry.writeUInt32LE(header.length + entry.length, 12);

fs.writeFileSync(path.join(outDir, "icon.ico"), Buffer.concat([header, entry, png256]));
console.log("Wrote build/icon.png, icon-256.png, icon-512.png and build/icon.ico");
