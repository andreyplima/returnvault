import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import {
  brandKey,
  knownBrand,
  normalizeDomain,
  objectValue,
  officialUrl,
  type LinkResult,
} from "../../../src/lib/registration-packet";
import { AWS_REGION, settings } from "../shared/settings";

/**
 * Remembers registration pages, so the same brand is not searched and paid for
 * twice. Links expire: 30 days for a page that was found, 1 day for "none".
 */

const DAY = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 2000;
const s3 = new S3Client({ region: AWS_REGION, maxAttempts: 1 });
const memory = new Map<string, { expires: number; value: LinkResult }>();

/**
 * One person's search must never decide the link another person sees. A result
 * is shared only when it came from the official website on our own brand list.
 * Anything found on a website the user typed returns null here, so it goes back
 * to that user alone and is not stored on the server.
 */
export function sharedCacheKey(brand: string, domain: string): string | null {
  const known = knownBrand(brand);
  if (!known?.domain || known.domain !== domain) return null;
  const hash = createHash("sha256").update(`${brandKey(known.brand)}|${domain}`).digest("hex");
  return `registration-url-cache/v2-${hash}.json`;
}

/** Saved links are checked again when read, never trusted as they are. */
function parseSaved(raw: string, domain: string): { expires: number; value: LinkResult } | null {
  const { expires, value } = objectValue(JSON.parse(raw));
  if (typeof expires !== "number" || expires <= Date.now()) return null;
  const v = objectValue(value);
  if (normalizeDomain(v.domain) !== domain) return null;
  const registrationUrl = officialUrl(v.registrationUrl, domain);
  const sourceUrl = officialUrl(v.sourceUrl, domain);
  if (v.registrationUrl && (!registrationUrl || !sourceUrl)) return null;
  const origin = v.origin === "official-site" ? "official-site" : "web-search";
  return {
    expires,
    value: {
      registrationUrl,
      sourceUrl: registrationUrl ? sourceUrl : null,
      origin: registrationUrl ? origin : "none",
      domain,
      ...(typeof v.message === "string" ? { message: v.message } : {}),
    },
  };
}

export async function readCache(key: string | null, domain: string): Promise<LinkResult | null> {
  if (!key) return null;
  const remembered = memory.get(key);
  if (remembered && remembered.expires > Date.now()) return { ...remembered.value, cached: true };
  const bucket = settings.bucket();
  if (!bucket) return null;
  try {
    const { Body } = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }), {
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const saved = parseSaved((await Body?.transformToString()) ?? "", domain);
    if (!saved) return null;
    memory.set(key, saved);
    return { ...saved.value, cached: true };
  } catch {
    return null; // Nothing saved yet, or unreadable: search again.
  }
}

export async function writeCache(key: string | null, result: LinkResult): Promise<void> {
  if (!key) return;
  // Only the link itself. No model details, and nothing about who searched.
  const { registrationUrl, sourceUrl, origin, domain, message } = result;
  const value: LinkResult = {
    registrationUrl, sourceUrl, origin, domain, ...(message ? { message } : {}),
  };
  const entry = { expires: Date.now() + (registrationUrl ? 30 : 1) * DAY, value };
  if (memory.size > 200) memory.clear();
  memory.set(key, entry);
  const bucket = settings.bucket();
  if (!bucket) return;
  try {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: JSON.stringify(entry),
        ContentType: "application/json",
      }),
      { abortSignal: AbortSignal.timeout(TIMEOUT_MS) }
    );
  } catch {
    console.warn(JSON.stringify({ event: "registration_cache_write_failed" }));
  }
}
