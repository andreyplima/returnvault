import { parseReceiptText, type ParsedReceiptLine } from "./receipt-ocr-parser";
import type { ExtractedReceipt } from "./types";

export interface OcrProgress {
  label: string;
  percent: number;
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("This image format could not be opened. Try a JPEG or PNG photo."));
    img.src = src;
  });
}

/** Only the OCR copy is resized; the original photo remains attached. */
async function prepareImage(file: File | Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) throw new Error("The receipt image is empty.");

    let scale = Math.min(1, 1800 / w, 3200 / h);
    if (w < 800) scale = Math.min(2, 1000 / w, 1800 / w, 3200 / h);
    const maxPixels = 5_000_000;
    if (w * h * scale * scale > maxPixels) {
      scale = Math.sqrt(maxPixels / (w * h));
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not prepare the receipt image.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = pixels.data;
    const hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) {
      const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = g;
      hist[g] += 1;
    }
    const count = canvas.width * canvas.height;
    const percentile = (p: number) => {
      let sum = 0;
      for (let v = 0; v < 256; v += 1) {
        sum += hist[v];
        if (sum >= count * p) return v;
      }
      return 255;
    };
    let lo = percentile(0.01);
    let hi = percentile(0.99);
    if (hi - lo < 40) {
      lo = 0;
      hi = 255;
    }
    for (let i = 0; i < d.length; i += 4) {
      const g = Math.max(0, Math.min(255, Math.round(((d[i] - lo) * 255) / (hi - lo))));
      d[i] = g;
      d[i + 1] = g;
      d[i + 2] = g;
      d[i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface OcrLine extends ParsedReceiptLine {
  bbox: { x0: number; y0: number; x1: number; y1: number };
  slope: number;
}

/**
 * Tesseract sometimes reads prices in a separate column. Rejoin segments that
 * sit on the same printed row, allowing for a slightly rotated photo.
 */
function joinRows(lines: OcrLine[], fallbackText: string): { text: string; lines: ParsedReceiptLine[] } {
  if (lines.length === 0) return { text: fallbackText, lines: [] };
  const slopes = lines
    .filter((l) => l.bbox.x1 - l.bbox.x0 > 150)
    .map((l) => l.slope)
    .sort((a, b) => a - b);
  const slope = slopes.length ? slopes[Math.floor(slopes.length / 2)] : 0;

  // Interleaved / already complete rows: preserve Tesseract's reading order
  // unless there are separate columns.
  const separated = lines.some((a, i) =>
    lines.some((b, j) => {
      if (i >= j) return false;
      const left = a.bbox.x0 <= b.bbox.x0 ? a : b;
      const right = left === a ? b : a;
      if (left.bbox.x1 >= right.bbox.x0) return false;
      const ya = (left.bbox.y0 + left.bbox.y1) / 2 - slope * (left.bbox.x0 + left.bbox.x1) / 2;
      const yb = (right.bbox.y0 + right.bbox.y1) / 2 - slope * (right.bbox.x0 + right.bbox.x1) / 2;
      const h = Math.max(left.bbox.y1 - left.bbox.y0, right.bbox.y1 - right.bbox.y0);
      return Math.abs(ya - yb) < h * 0.5;
    })
  );
  const strip = (l: OcrLine) => ({ text: l.text, confidence: l.confidence });
  if (!separated) return { text: fallbackText, lines: lines.map(strip) };

  const pos = (l: OcrLine) =>
    (l.bbox.y0 + l.bbox.y1) / 2 - slope * (l.bbox.x0 + l.bbox.x1) / 2;
  const sorted = [...lines].sort((a, b) => pos(a) - pos(b));
  const rows: OcrLine[][] = [];
  for (const line of sorted) {
    const last = rows[rows.length - 1];
    if (last) {
      const first = last[0];
      const height = Math.min(
        first.bbox.y1 - first.bbox.y0,
        line.bbox.y1 - line.bbox.y0
      );
      const overlaps = last.some(
        (o) => Math.min(o.bbox.x1, line.bbox.x1) - Math.max(o.bbox.x0, line.bbox.x0) > 2
      );
      if (!overlaps && Math.abs(pos(first) - pos(line)) <= height * 0.5) {
        last.push(line);
        continue;
      }
    }
    rows.push([line]);
  }
  const merged = rows.map((row) => {
    row.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    return {
      text: row.map((l) => l.text.trim()).join("   "),
      confidence: Math.min(...row.map((l) => l.confidence)),
    };
  });
  return { text: merged.map((l) => l.text).join(String.fromCharCode(10)), lines: merged };
}

export async function extractReceiptInBrowser(
  file: File | Blob,
  onProgress: (p: OcrProgress) => void = () => {}
): Promise<ExtractedReceipt> {
  onProgress({ label: "Preparing photo...", percent: 3 });
  const canvas = await prepareImage(file);
  let worker: import("tesseract.js").Worker | null = null;
  let cancelled = false;
  try {
    onProgress({ label: "Loading on-device text reader...", percent: 8 });
    const mod = await import("tesseract.js");
    const Tesseract = mod.default ?? mod;
    const base = window.location.origin + "/ocr";
    let fail: (e: Error) => void = () => {};
    const failed = new Promise<never>((_, reject) => {
      fail = reject;
    });
    // Avoid an unhandled rejection if the worker reports an error late.
    failed.catch(() => {});

    const work = async () => {
      const created = await Tesseract.createWorker("eng", 1, {
        workerPath: base + "/worker.min.js",
        corePath: base + "/",
        langPath: base,
        workerBlobURL: false,
        logger: (m) => {
          if (m.status === "recognizing text") {
            onProgress({
              label: "Reading receipt on this device...",
              percent: Math.round(40 + 55 * (m.progress || 0)),
            });
          } else if (m.status) {
            onProgress({ label: "Loading on-device text reader...", percent: 25 });
          }
        },
        errorHandler: (e) => fail(e instanceof Error ? e : new Error(String(e))),
      });
      if (cancelled) {
        void created.terminate();
        throw new Error("Reading the receipt took too long.");
      }
      worker = created;
      await created.setParameters({
        tessedit_pageseg_mode: "6" as import("tesseract.js").PSM,
        preserve_interword_spaces: "1",
      });
      const { data } = await created.recognize(canvas, {}, { text: true, blocks: true });
      const lines: OcrLine[] = [];
      for (const block of data.blocks ?? []) {
        for (const paragraph of block.paragraphs ?? []) {
          for (const line of paragraph.lines ?? []) {
            if (!line.text.trim()) continue;
            const b = line.baseline;
            const slope =
              b && b.x1 > b.x0 ? (b.y1 - b.y0) / (b.x1 - b.x0) : 0;
            lines.push({
              text: line.text.trim(),
              confidence: line.confidence,
              bbox: line.bbox,
              slope: Math.abs(slope) < 0.2 ? slope : 0,
            });
          }
        }
      }
      const joined = joinRows(lines, data.text);
      let parsed = parseReceiptText(joined.text, {
        lines: joined.lines,
        confidence: data.confidence,
      });
      if (joined.text !== data.text && parsed.items.length === 0) {
        const original = parseReceiptText(data.text, {
          lines,
          confidence: data.confidence,
        });
        if (original.items.length > 0) parsed = original;
      }
      if (parsed.items.length === 0 && !cancelled) {
        await created.setParameters({
          tessedit_pageseg_mode: "3" as import("tesseract.js").PSM,
        });
        const retry = await created.recognize(canvas, {}, { text: true, blocks: true });
        const retryLines: ParsedReceiptLine[] = [];
        for (const block of retry.data.blocks ?? []) {
          for (const paragraph of block.paragraphs ?? []) {
            for (const line of paragraph.lines ?? []) {
              retryLines.push({ text: line.text.trim(), confidence: line.confidence });
            }
          }
        }
        const alternative = parseReceiptText(retry.data.text, {
          lines: retryLines,
          confidence: retry.data.confidence,
        });
        if (alternative.items.length > parsed.items.length || retry.data.confidence > data.confidence + 10) {
          parsed = alternative;
        }
      }
      onProgress({ label: "Receipt read", percent: 100 });
      return parsed;
    };
    return await withTimeout(
      Promise.race([work(), failed]),
      90_000,
      "Reading the receipt took too long. Try a clearer or smaller photo."
    );
  } finally {
    cancelled = true;
    const active = worker as import("tesseract.js").Worker | null;
    if (active) await active.terminate().catch(() => {});
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function recognizeLabelInBrowser(
  file: File | Blob,
  onProgress: (p: OcrProgress) => void = () => {}
): Promise<{ text: string; confidence: number }> {
  const canvas = await prepareImage(file);
  let worker: import("tesseract.js").Worker | null = null;
  let cancelled = false;
  try {
    const mod = await import("tesseract.js");
    const Tesseract = mod.default ?? mod;
    const base = window.location.origin + "/ocr";
    let fail: (e: Error) => void = () => {};
    const failed = new Promise<never>((_, reject) => { fail = reject; });
    failed.catch(() => {});
    const work = async () => {
      const created = await Tesseract.createWorker("eng", 1, {
        workerPath: base + "/worker.min.js",
        corePath: base + "/",
        langPath: base,
        workerBlobURL: false,
        logger: (m) => {
          if (m.status === "recognizing text") {
            onProgress({
              label: "Reading label on this device... " + Math.round((m.progress || 0) * 100) + "%",
              percent: Math.round((m.progress || 0) * 100),
            });
          }
        },
        errorHandler: (e) => fail(e instanceof Error ? e : new Error(String(e))),
      });
      if (cancelled) {
        void created.terminate();
        throw new Error("Reading the label took too long.");
      }
      worker = created;
      await created.setParameters({
        tessedit_pageseg_mode: "6" as import("tesseract.js").PSM,
        preserve_interword_spaces: "1",
      });
      let { data } = await created.recognize(canvas, {}, { text: true });
      if (!cancelled && (data.confidence < 45 || !data.text.trim())) {
        await created.setParameters({
          tessedit_pageseg_mode: "11" as import("tesseract.js").PSM,
        });
        const retry = await created.recognize(canvas, {}, { text: true });
        if (retry.data.text.trim() && (!data.text.trim() || retry.data.confidence > data.confidence)) {
          data = retry.data;
        }
      }
      return { text: data.text, confidence: data.confidence };
    };
    return await withTimeout(
      Promise.race([work(), failed]),
      90000,
      "Reading the label took too long. Try a clearer photo."
    );
  } finally {
    cancelled = true;
    const active = worker as import("tesseract.js").Worker | null;
    if (active) await active.terminate().catch(() => {});
    canvas.width = 0;
    canvas.height = 0;
  }
}
