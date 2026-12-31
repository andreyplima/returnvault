import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dest = path.join(root, "public", "ocr");
fs.mkdirSync(dest, { recursive: true });

const files = [
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
  ["tesseract.js/LICENSE.md", "LICENSE-tesseract.txt"],
];
for (const [from, to] of files) {
  const src = path.join(root, "node_modules", from);
  const target = path.join(dest, to);
  if (fs.existsSync(target)) {
    const a = fs.statSync(src), b = fs.statSync(target);
    if (a.size === b.size && a.mtimeMs <= b.mtimeMs + 1000) continue;
  }
  fs.copyFileSync(src, target);
}
