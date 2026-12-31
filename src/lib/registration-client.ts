import { generateClient } from "aws-amplify/data";
import { fetchAuthSession, fetchUserAttributes, updateUserAttributes } from "aws-amplify/auth";
import { remove, uploadData } from "aws-amplify/storage";
import type { Schema } from "../../amplify/data/resource";
import { getBackendMode, hasStoredCloudSession } from "./data-adapter";
import { withTimeout } from "./browser-ocr";
import {
  EMPTY_PROFILE,
  PROFILE_FIELDS,
  curatedLink,
  knownBrand,
  brandKey,
  normalizeDomain,
  objectValue,
  splitName,
  textValue,
  type ContactProfile,
  type IdentityProfile,
  type LabelResult,
  type LinkResult,
  type RegistrationPacket,
  type ReviewResult,
  parseProductLabel,
} from "./registration-packet";
import type { TrackedItem } from "./types";

const client = () => generateClient<Schema>({ authMode: "userPool" });

export const DEMO_CONTACT: ContactProfile = {
  phone: "201-555-0142",
  address1: "100 Example Avenue",
  address2: "Apt 2B",
  city: "Newark",
  state: "NJ",
  postalCode: "07102",
  country: "United States",
};

async function cloudIdentity() {
  if (getBackendMode() !== "amplify") return null;
  try {
    const s = await fetchAuthSession();
    const id = s.tokens?.idToken;
    const sub = id?.payload?.sub;
    if (!id || typeof sub !== "string" || !sub) return null;
    return { session: s, idToken: id.toString(), sub, claims: id.payload as Record<string, unknown> };
  } catch {
    return null;
  }
}

/** Server messages about the daily limit are written for people, so show them. */
export function isDailyLimitMessage(message: string): boolean {
  return /daily limit/i.test(message);
}

export async function isRegistrationCloud(): Promise<boolean> {
  return Boolean(await cloudIdentity());
}

function contactOf(v: unknown): ContactProfile {
  const o = objectValue(v);
  const out = { ...EMPTY_PROFILE };
  for (const k of PROFILE_FIELDS) out[k] = textValue(o[k]);
  return out;
}

export interface LoadedProfile extends IdentityProfile {
  ownerKey: string;
}

export async function loadRegistrationProfile(
  fallback: { name: string; email: string } = { name: "Jordan Demo", email: "demo.user@example.com" }
): Promise<LoadedProfile> {
  const auth = await cloudIdentity();
  if (!auth) {
    // Never show demo details to someone whose sign-in just failed to load.
    if (getBackendMode() === "amplify" && hasStoredCloudSession()) {
      throw new Error("Sign in again to use your registration details.");
    }
    let stored: Record<string, unknown> | null = null;
    try {
      const raw = window.localStorage.getItem("returnvault:registration-profile:demo");
      if (raw) stored = objectValue(JSON.parse(raw));
    } catch {
      // Use demo defaults.
    }
    const names = splitName(fallback.name);
    return {
      ownerKey: "demo",
      firstName: stored && typeof stored.firstName === "string" && stored.firstName
        ? stored.firstName : names.firstName,
      lastName: stored && typeof stored.lastName === "string" && stored.firstName
        ? stored.lastName : names.lastName,
      email: fallback.email || "demo.user@example.com",
      contact: stored ? contactOf(stored) : { ...DEMO_CONTACT },
    };
  }

  const res = await client().models.RegistrationProfile.get({
    id: "registration:" + auth.sub,
  });
  if (res.errors?.length && !res.data) {
    throw new Error(res.errors[0]?.message || "Could not load your registration profile.");
  }
  let attrs: Record<string, unknown> = { ...auth.claims };
  try {
    const fresh = await fetchUserAttributes();
    attrs = { ...attrs, ...fresh };
  } catch {
    // The signed-in token still contains the account profile.
  }
  const saved = res.data;
  const full = splitName(textValue(attrs.name));
  const given = textValue(attrs.given_name);
  const family = textValue(attrs.family_name);
  return {
    ownerKey: auth.sub,
    firstName: given || full.firstName || textValue(saved?.firstName),
    lastName: family || (!given ? full.lastName : "") || textValue(saved?.lastName),
    email: textValue(attrs.email) || fallback.email,
    contact: contactOf(saved),
  };
}

export async function saveRegistrationProfile(profile: LoadedProfile): Promise<void> {
  const auth = await cloudIdentity();
  if ((auth?.sub ?? "demo") !== profile.ownerKey) {
    throw new Error("Your account changed. Reopen settings and try again.");
  }
  const payload = {
    ...contactOf(profile.contact),
    firstName: profile.firstName.trim(),
    lastName: profile.lastName.trim(),
  };
  if (!auth) {
    window.localStorage.setItem(
      "returnvault:registration-profile:demo",
      JSON.stringify(payload)
    );
  } else {
    const attrs = await fetchUserAttributes().catch(() => null);
    const changes: { given_name?: string; family_name?: string } = {};
    if (payload.firstName && payload.firstName !== (attrs?.given_name ?? "")) {
      changes.given_name = payload.firstName;
    }
    if (payload.lastName && payload.lastName !== (attrs?.family_name ?? "")) {
      changes.family_name = payload.lastName;
    }
    if (Object.keys(changes).length) {
      await updateUserAttributes({ userAttributes: changes });
    }
    const c = client();
    const id = "registration:" + auth.sub;
    const existing = await c.models.RegistrationProfile.get({ id });
    const res = existing.data
      ? await c.models.RegistrationProfile.update({ id, ...payload })
      : await c.models.RegistrationProfile.create({ id, ...payload });
    if (!res.data) {
      throw new Error(res.errors?.[0]?.message || "Could not save your registration profile.");
    }
  }
  window.dispatchEvent(new Event("returnvault:registration-profile"));
}

export async function downscaleRegistrationImage(file: Blob, maxSide = 1500): Promise<Blob> {
  if (!file.type.startsWith("image/") && file.type) {
    throw new Error("Choose an image file.");
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not open this image. Try a JPEG or PNG."));
      el.src = url;
    });
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) throw new Error("This image is empty.");
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not prepare this image.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    try {
      return await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => b ? resolve(b) : reject(new Error("Could not prepare this image.")),
          "image/jpeg",
          0.88
        )
      );
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

type Mode = "label" | "prepare" | "registration-link" | "review";

async function invoke<T>(
  mode: Mode,
  payload: Record<string, unknown> = {},
  files: Blob[] = []
): Promise<T> {
  const auth = await cloudIdentity();
  if (!auth?.session.identityId) throw new Error("Sign in to use AI registration features.");
  const paths: string[] = [];
  const work = async (): Promise<T> => {
    const blobs = await Promise.all(
      files.map((f) => downscaleRegistrationImage(f, files.length > 1 ? 1200 : 1500))
    );
    await Promise.all(
      blobs.map(async (blob) => {
        const path =
          "receipts/" + auth.session.identityId + "/registration-" + crypto.randomUUID() + ".jpg";
        paths.push(path);
        await uploadData({
          path,
          data: blob,
          options: { contentType: "image/jpeg" },
        }).result;
      })
    );
    const res = await client().queries.extractReceipt({
      sourceType: mode,
      payload: JSON.stringify(payload),
      ...(mode === "label" ? { imagePath: paths[0] } : {}),
      ...(mode === "review" ? { imagePaths: [...paths] } : {}),
      ...(files.length ? { idToken: auth.idToken } : {}),
    });
    if (!res.data) throw new Error(res.errors?.[0]?.message || "AI request failed.");
    return (typeof res.data === "string" ? JSON.parse(res.data) : res.data) as T;
  };
  const task = work();
  const cleanup = task.finally(async () => {
    await Promise.all(paths.map((path) => remove({ path }).catch(() => {})));
  });
  // Handle late failures after the UI timeout.
  cleanup.catch(() => {});
  return withTimeout(cleanup, 29000, "The AI request timed out. Try again.");
}

export async function scanProductLabel(
  file: File,
  onProgress: (message: string) => void = () => {},
  localOnly = false
): Promise<LabelResult & { fallbackReason?: string }> {
  let fallbackReason = "";
  if (!localOnly && (await cloudIdentity())) {
    try {
      onProgress("Reading product label...");
      return await invoke<LabelResult>("label", {}, [file]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      fallbackReason = isDailyLimitMessage(message)
        ? message + " "
        : "AI label reading was unavailable. ";
    }
  }
  onProgress("Reading product label on this device...");
  const { recognizeLabelInBrowser } = await import("./browser-ocr");
  const ocr = await recognizeLabelInBrowser(file, (p) => onProgress(p.label));
  return {
    fields: parseProductLabel(ocr.text, ocr.confidence),
    engine: "browser-ocr",
    fallbackReason,
  };
}

export interface PreparedProduct {
  brand: string;
  productType: string;
  modelNumber: string;
  officialDomain: string | null;
  model?: string;
  usage?: LabelResult["usage"];
}

export async function prepareProduct(
  item: TrackedItem,
  packet: RegistrationPacket
): Promise<PreparedProduct> {
  return invoke<PreparedProduct>("prepare", {
    itemName: item.itemName,
    category: item.category,
    store: item.storeName,
    notes: item.notes,
    brand: packet.brand,
    modelNumber: packet.modelNumber,
  });
}

export async function findRegistrationLink(
  brand: string,
  domain?: string | null
): Promise<LinkResult> {
  const curated = curatedLink(brand);
  if (curated) return curated;
  if (!brand.trim()) {
    return {
      registrationUrl: null, sourceUrl: null, origin: "none",
      message: "Enter the product brand first.",
    };
  }
  const auth = await cloudIdentity();
  if (!auth) {
    return {
      registrationUrl: null, sourceUrl: null, origin: "none",
      message: "Sign in to search for this brand's official registration page.",
    };
  }
  // The link depends on the website searched, so the website is part of the key.
  const known = knownBrand(brand);
  const key =
    "returnvault:registration-link:v2:" +
    brandKey(known?.brand ?? brand) + ":" +
    (known?.domain || normalizeDomain(domain) || "any");
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const c = JSON.parse(raw) as { expires: number; value: LinkResult };
      if (c.expires > Date.now()) return { ...c.value, cached: true, usage: undefined, model: undefined };
    }
  } catch {
    // Continue with the server cache.
  }
  let result: LinkResult;
  try {
    result = await invoke<LinkResult>("registration-link", {
      brand,
      domain: domain ?? null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    result = {
      registrationUrl: null, sourceUrl: null, origin: "none",
      message: isDailyLimitMessage(message) ? message : "Web search is unavailable right now.",
    };
  }
  if (result.origin === "none" && result.message === "Web search is unavailable right now.") {
    try {
      result = await invoke<LinkResult>("registration-link", {
        brand,
        domain: domain ?? null,
        fallback: true,
      });
    } catch {
      // Keep the manual option available.
    }
  }
  if (result.registrationUrl || result.message?.startsWith("No verified")) {
    try {
      const { usage: _usage, model: _model, ...value } = result;
      void _usage;
      void _model;
      window.localStorage.setItem(
        key,
        JSON.stringify({
          expires: Date.now() + (result.registrationUrl ? 30 : 1) * 86400000,
          value,
        })
      );
    } catch {
      // Caching is optional.
    }
  }
  return result;
}

export async function reviewRegistrationForm(
  packet: RegistrationPacket,
  files: File[]
): Promise<ReviewResult> {
  if (files.length < 1 || files.length > 3) {
    throw new Error("Upload between one and three screenshots.");
  }
  return invoke<ReviewResult>("review", { packet }, files);
}

export async function copyRegistrationText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Try the legacy copy method.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
