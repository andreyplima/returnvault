import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import {
  CognitoIdentityClient,
  GetIdCommand,
} from "@aws-sdk/client-cognito-identity";
import { randomUUID } from "node:crypto";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import type { PreparedImage } from "./types";

const region = process.env.AWS_REGION ?? "us-east-1";
const s3 = new S3Client({ region, maxAttempts: 2 });
const cognito = new CognitoIdentityClient({ region, maxAttempts: 2 });

export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_INLINE_BYTES = 4 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const MAX_PIXELS = 30_000_000;
export const MAX_WIDTH = 1500;
export const MAX_HEIGHT = 1500;

export interface ImageArguments {
  imagePath?: string | null;
  idToken?: string | null;
  imageBase64?: string | null;
  imageMimeType?: string | null;
}

export interface ImageEvent {
  arguments: ImageArguments;
  identity?: {
    sub?: string;
    cognitoIdentityId?: string;
  } | null;
  typeName?: string;
}

function bucket(): string {
  const b = process.env.RECEIPT_VAULT_BUCKET_NAME;
  if (!b) throw new Error("Receipt storage is not configured.");
  return b;
}

export function parseReceiptPath(path: string): { identityId: string } {
  const parts = path.split("/");
  if (
    parts.length !== 3 ||
    parts[0] !== "receipts" ||
    !/^[a-z0-9-]+:[a-zA-Z0-9-]+$/.test(parts[1]) ||
    !/^[a-zA-Z0-9._-]+$/.test(parts[2]) ||
    parts[2] === "." ||
    parts[2] === ".."
  ) {
    throw new Error("Invalid receipt image path.");
  }
  return { identityId: parts[1] };
}

export async function authorizePath(event: ImageEvent, path: string): Promise<void> {
  const { identityId } = parseReceiptPath(path);
  // Direct Lambda invocations are restricted by IAM. AppSync always supplies
  // typeName and the caller's identity.
  if (!event.typeName && !event.identity) return;

  if (event.identity?.cognitoIdentityId) {
    if (event.identity.cognitoIdentityId === identityId) return;
    throw new Error("You do not have access to this receipt image.");
  }
  const sub = event.identity?.sub;
  const token = event.arguments.idToken;
  const pool = process.env.AUTH_USER_POOL_ID;
  const identityPool = process.env.AUTH_IDENTITY_POOL_ID;
  if (!sub || !token || !pool || !identityPool || token.length > 12000) {
    throw new Error("Sign in to extract a receipt from storage.");
  }
  // Cognito Identity validates the ID token in GetId. The decoded subject is
  // used only to bind that token to the authenticated AppSync caller.
  let claims: { sub?: string; token_use?: string };
  try {
    claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid sign-in token.");
  }
  if (claims.sub !== sub || claims.token_use !== "id") {
    throw new Error("You do not have access to this receipt image.");
  }
  const result = await cognito.send(
    new GetIdCommand({
      IdentityPoolId: identityPool,
      Logins: { ["cognito-idp." + region + ".amazonaws.com/" + pool]: token },
    }),
    { abortSignal: AbortSignal.timeout(4000) }
  );
  if (result.IdentityId !== identityId) {
    throw new Error("You do not have access to this receipt image.");
  }
}

async function readS3(path: string): Promise<Buffer> {
  const signal = AbortSignal.timeout(5000);
  const obj = await s3.send(
    new GetObjectCommand({ Bucket: bucket(), Key: path }),
    { abortSignal: signal }
  );
  if (!obj.Body) throw new Error("Receipt image is empty.");
  if ((obj.ContentLength ?? 0) > MAX_IMAGE_BYTES) {
    (obj.Body as { destroy?: () => void }).destroy?.();
    throw new Error("Receipt image is too large.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of obj.Body as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_IMAGE_BYTES) {
      (obj.Body as { destroy?: () => void }).destroy?.();
      throw new Error("Receipt image is too large.");
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function loadReceiptImage(event: ImageEvent): Promise<PreparedImage> {
  const args = event.arguments;
  if (args.imagePath) {
    await authorizePath(event, args.imagePath);
    return prepareImage(await readS3(args.imagePath));
  }
  // Compatibility path for older clients: stage the inline image in S3, then
  // read it back through the same storage path.
  if (!args.imageBase64) throw new Error("No receipt image was provided.");
  if (args.imageBase64.length > Math.ceil((MAX_INLINE_BYTES * 4) / 3) + 100) {
    throw new Error("Receipt image is too large.");
  }
  const marker = ";base64,";
  const encoded = args.imageBase64.startsWith("data:image/") && args.imageBase64.includes(marker)
    ? args.imageBase64.slice(args.imageBase64.indexOf(marker) + marker.length)
    : args.imageBase64;
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error("Invalid receipt image.");
  }
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > MAX_INLINE_BYTES) throw new Error("Receipt image is too large.");
  detectType(bytes);
  const key = "extraction-temp/" + randomUUID();
  try {
    await s3.send(
      new PutObjectCommand({ Bucket: bucket(), Key: key, Body: bytes }),
      { abortSignal: AbortSignal.timeout(5000) }
    );
    return prepareImage(await readS3(key));
  } finally {
    await s3
      .send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }), {
        abortSignal: AbortSignal.timeout(2000),
      })
      .catch(() => {});
  }
}

function detectType(b: Buffer): PreparedImage["mimeType"] {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (b.length >= 6 && /^GIF8[79]a$/.test(b.toString("ascii", 0, 6))) return "image/gif";
  throw new Error("Unsupported receipt image. Use JPEG, PNG, WebP, or GIF.");
}

interface JpegInfo {
  width: number;
  height: number;
  orientation: number;
}

const ExifTag = String.fromCharCode(69, 120, 105, 102, 0, 0);

function jpegInfo(b: Buffer): JpegInfo {
  let i = 2;
  let width = 0;
  let height = 0;
  let orientation = 1;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) break;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) break;
    const start = i + 4;
    const end = i + 2 + len;
    if (
      marker >= 0xc0 && marker <= 0xcf &&
      marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc &&
      len >= 7
    ) {
      height = b.readUInt16BE(start + 1);
      width = b.readUInt16BE(start + 3);
    }
    if (marker === 0xe1 && len >= 16 && b.toString("ascii", start, start + 6) === ExifTag) {
      const t = start + 6;
      const order = b.toString("ascii", t, t + 2);
      const le = order === "II";
      if (le || order === "MM") {
        const u16 = (p: number) => p + 2 <= end ? (le ? b.readUInt16LE(p) : b.readUInt16BE(p)) : 0;
        const u32 = (p: number) => p + 4 <= end ? (le ? b.readUInt32LE(p) : b.readUInt32BE(p)) : 0;
        const dir = t + u32(t + 4);
        const count = u16(dir);
        for (let n = 0; n < count; n += 1) {
          const e = dir + 2 + n * 12;
          if (e + 12 > end) break;
          if (u16(e) === 0x0112) orientation = u16(e + 8);
        }
      }
    }
    i = end;
  }
  return { width, height, orientation };
}

export function prepareImage(bytes: Buffer): PreparedImage {
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) {
    throw new Error("Receipt image is empty or too large.");
  }
  const mimeType = detectType(bytes);
  if (mimeType === "image/webp" || mimeType === "image/gif") {
    if (bytes.length > MAX_OUTPUT_BYTES) throw new Error("Receipt image is too large.");
    return { bytes, mimeType };
  }

  let info: JpegInfo;
  if (mimeType === "image/png") {
    if (bytes.length < 24) throw new Error("Invalid receipt image.");
    info = { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), orientation: 1 };
  } else {
    info = jpegInfo(bytes);
  }
  const { width: w, height: h } = info;
  if (!w || !h || w * h > MAX_PIXELS) {
    throw new Error("Receipt image dimensions are invalid or too large.");
  }

  const rotated = info.orientation >= 5 && info.orientation <= 8;
  const visibleW = rotated ? h : w;
  const visibleH = rotated ? w : h;
  if (visibleW <= MAX_WIDTH && visibleH <= MAX_HEIGHT && bytes.length <= MAX_OUTPUT_BYTES) {
    return { bytes, mimeType };
  }

  const decoded =
    mimeType === "image/png"
      ? PNG.sync.read(bytes)
      : jpeg.decode(bytes, {
          useTArray: true,
          formatAsRGBA: true,
          maxResolutionInMP: 30,
          maxMemoryUsageInMB: 512,
        });

  const scale = Math.min(1, MAX_WIDTH / visibleW, MAX_HEIGHT / visibleH);
  const outW = Math.max(1, Math.round(visibleW * scale));
  const outH = Math.max(1, Math.round(visibleH * scale));
  const out = Buffer.alloc(outW * outH * 4);

  for (let y = 0; y < outH; y += 1) {
    const y0 = Math.floor((y * visibleH) / outH);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * visibleH) / outH));
    for (let x = 0; x < outW; x += 1) {
      const x0 = Math.floor((x * visibleW) / outW);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * visibleW) / outW));
      let r = 0, g = 0, b = 0, count = 0;
      for (let yy = y0; yy < y1; yy += 1) {
        for (let xx = x0; xx < x1; xx += 1) {
          let sx = xx, sy = yy;
          switch (info.orientation) {
            case 2: sx = w - 1 - xx; sy = yy; break;
            case 3: sx = w - 1 - xx; sy = h - 1 - yy; break;
            case 4: sx = xx; sy = h - 1 - yy; break;
            case 5: sx = yy; sy = xx; break;
            case 6: sx = yy; sy = h - 1 - xx; break;
            case 7: sx = w - 1 - yy; sy = h - 1 - xx; break;
            case 8: sx = w - 1 - yy; sy = xx; break;
          }
          const p = (sy * w + sx) * 4;
          const a = decoded.data[p + 3] / 255;
          r += decoded.data[p] * a + 255 * (1 - a);
          g += decoded.data[p + 1] * a + 255 * (1 - a);
          b += decoded.data[p + 2] * a + 255 * (1 - a);
          count += 1;
        }
      }
      const q = (y * outW + x) * 4;
      out[q] = Math.round(r / count);
      out[q + 1] = Math.round(g / count);
      out[q + 2] = Math.round(b / count);
      out[q + 3] = 255;
    }
  }
  let encoded = jpeg.encode({ width: outW, height: outH, data: out }, 85).data;
  if (encoded.length > MAX_OUTPUT_BYTES) {
    encoded = jpeg.encode({ width: outW, height: outH, data: out }, 65).data;
  }
  if (encoded.length > MAX_OUTPUT_BYTES) throw new Error("Receipt image is too large.");
  return { bytes: encoded, mimeType: "image/jpeg" };
}
