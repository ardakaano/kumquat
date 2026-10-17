import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const out = path.resolve(process.cwd(), "public/textures");
fs.mkdirSync(out, { recursive: true });

function noise(size: number, spread: number) {
  const buf = Buffer.alloc(size * size * 4);
  let seed = 1337;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < size * size; i++) {
    const v = (rnd() + rnd() + rnd() - 1.5) / 1.5; // roughly -1..1, bell shaped
    const light = v > 0;
    const c = light ? 255 : 0;
    buf[i * 4] = c;
    buf[i * 4 + 1] = c;
    buf[i * 4 + 2] = c;
    buf[i * 4 + 3] = Math.min(255, Math.round(Math.abs(v) * spread));
  }
  return buf;
}

(async () => {
  await sharp(noise(512, 150), { raw: { width: 512, height: 512, channels: 4 } }).png({ compressionLevel: 9 }).toFile(path.join(out, "grain.png"));
  console.log("wrote", path.join(out, "grain.png"));
})();
