import {
  BRAND_REGISTRATION_TABLE,
  lookupBrand,
  type BrandRegistrationEntry,
} from "./registration";
import type { TrackedItem } from "./types";

export const PACKET_FIELDS = [
  ["firstName", "First name"],
  ["lastName", "Last name"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["address1", "Street address"],
  ["address2", "Apartment / suite"],
  ["city", "City"],
  ["state", "State / province"],
  ["postalCode", "ZIP / postal code"],
  ["country", "Country"],
  ["brand", "Brand"],
  ["productName", "Product"],
  ["productType", "Product type"],
  ["modelNumber", "Model number"],
  ["serialNumber", "Serial number"],
  ["manufactureDate", "Manufacture date"],
  ["purchaseDate", "Purchase date"],
  ["store", "Store"],
  ["price", "Price"],
  ["orderNumber", "Order number"],
] as const;

export type PacketKey = (typeof PACKET_FIELDS)[number][0];
export type RegistrationPacket = Record<PacketKey, string>;

export const PROFILE_FIELDS = [
  "phone",
  "address1",
  "address2",
  "city",
  "state",
  "postalCode",
  "country",
] as const;
export type ProfileKey = (typeof PROFILE_FIELDS)[number];
export type ContactProfile = Record<ProfileKey, string>;

export const EMPTY_PROFILE: ContactProfile = {
  phone: "",
  address1: "",
  address2: "",
  city: "",
  state: "",
  postalCode: "",
  country: "",
};

export const LABEL_FIELDS = [
  ["brand", "Brand"],
  ["modelNumber", "Model number"],
  ["serialNumber", "Serial number"],
  ["manufactureDate", "Manufacture date"],
] as const;
export type LabelKey = (typeof LABEL_FIELDS)[number][0];
export type LabelValues = Record<LabelKey, string>;

export interface UsageInfo {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  webSearches: number;
  estimatedCostUsd: number | null;
}
export interface AIMeta {
  model?: string;
  usage?: UsageInfo;
}
export interface LabelResult extends AIMeta {
  fields: Record<LabelKey, { value: string | null; confidence: number }>;
  engine: "openai" | "bedrock" | "browser-ocr";
}
export interface LinkResult extends AIMeta {
  registrationUrl: string | null;
  sourceUrl: string | null;
  origin: "curated" | "web-search" | "official-site" | "none";
  cached?: boolean;
  domain?: string | null;
  message?: string;
}
export type ReviewStatus = "pass" | "warn" | "fail";
export interface ReviewCheck {
  field: string;
  status: ReviewStatus;
  expected: string | null;
  observed: string | null;
  note: string;
}
export interface ReviewResult extends AIMeta {
  checks: ReviewCheck[];
  overall: ReviewStatus;
}

export function textValue(v: unknown, max = 300): string {
  if (typeof v !== "string" && typeof v !== "number") return "";
  const s = String(v).trim();
  return s.slice(0, max);
}

export function objectValue(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

export function parseLabelData(raw: string | null | undefined): LabelValues {
  let data: Record<string, unknown> = {};
  try {
    data = raw ? objectValue(JSON.parse(raw)) : {};
  } catch {
    // Ignore malformed legacy data.
  }
  return {
    brand: textValue(data.brand),
    modelNumber: textValue(data.modelNumber),
    serialNumber: textValue(data.serialNumber),
    manufactureDate: textValue(data.manufactureDate),
  };
}

export function normalizePacket(v: unknown): RegistrationPacket {
  const o = objectValue(v);
  const out = {} as RegistrationPacket;
  for (const [key] of PACKET_FIELDS) out[key] = textValue(o[key]);
  return out;
}

export function packetText(p: RegistrationPacket): string {
  return PACKET_FIELDS.filter(([key]) => p[key])
    .map(([key, label]) => label + ": " + p[key])
    .join(String.fromCharCode(10));
}

// Official domains for the curated brands and other common manufacturers.
const DOMAIN_TEXT =
  "Samsung=samsung.com;LG=lg.com;Sony=sony.com;Dyson=dyson.com;Bose=bose.com;" +
  "Breville=breville.com;Instant Pot=instantpot.com;DeWalt=dewalt.com;" +
  "Milwaukee=milwaukeetool.com;GE Appliances=geappliances.com;Nikon=nikonusa.com;" +
  "Apple=apple.com;KitchenAid=kitchenaid.com;Dell=dell.com;HP=hp.com;Lenovo=lenovo.com;" +
  "Whirlpool=whirlpool.com;Ninja=ninjakitchen.com;Shark=sharkclean.com;Canon=usa.canon.com;" +
  "Garmin=garmin.com;Anker=anker.com;Logitech=logitech.com;ASUS=asus.com;Acer=acer.com;" +
  "Microsoft=microsoft.com;Google=store.google.com;Nintendo=nintendo.com;JBL=jbl.com;" +
  "Sonos=sonos.com;Sennheiser=sennheiser.com;Beats=beatsbydre.com;GoPro=gopro.com;" +
  "DJI=dji.com;Panasonic=panasonic.com;Philips=usa.philips.com;Toshiba=toshiba.com;" +
  "Vizio=vizio.com;TCL=tcl.com;Hisense=hisense-usa.com;Roku=roku.com;" +
  "Cuisinart=cuisinart.com;Keurig=keurig.com;Nespresso=nespresso.com;" +
  "DeLonghi=delonghi.com;iRobot=irobot.com;Roborock=us.roborock.com;Eufy=eufy.com;" +
  "TP-Link=tp-link.com;Netgear=netgear.com;Ring=ring.com;Fitbit=fitbit.com;" +
  "Makita=makitatools.com;Ryobi=ryobitools.com;Bosch=boschtools.com;Black+Decker=blackanddecker.com;" +
  "Fujifilm=fujifilm-x.com;Epson=epson.com;Brother=brother-usa.com;MSI=msi.com;" +
  "Razer=razer.com;Corsair=corsair.com;Seagate=seagate.com;Western Digital=westerndigital.com;" +
  "SanDisk=sandisk.com;Xiaomi=mi.com;OnePlus=oneplus.com;Motorola=motorola.com;" +
  "Meta=meta.com;Oura=ouraring.com;Withings=withings.com;Polar=polar.com;" +
  "Hoover=hoover.com;Bissell=bissell.com;Frigidaire=frigidaire.com;Maytag=maytag.com;" +
  "Miele=mieleusa.com;Ninja Foodi=ninjakitchen.com;Vitamix=vitamix.com;" +
  "Hamilton Beach=hamiltonbeach.com;Oster=oster.com;Instant Brands=instantpot.com;" +
  "Weber=weber.com;Traeger=traeger.com;Peloton=onepeloton.com;" +
  "Audio-Technica=audio-technica.com;Beats by Dre=beatsbydre.com;Jabra=jabra.com;" +
  "Belkin=belkin.com;Asus=asus.com;eufy=eufy.com;Kohler=kohler.com;Panasonic Lumix=panasonic.com";

const DOMAINS: { brand: string; domain: string }[] = DOMAIN_TEXT.split(";")
  .filter(Boolean)
  .map((part) => {
    const i = part.indexOf("=");
    return { brand: part.slice(0, i), domain: part.slice(i + 1) };
  });

export function brandKey(brand: string): string {
  return brand.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function hasPhrase(text: string, phrase: string): boolean {
  const clean = (s: string) =>
    " " + s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const p = clean(phrase);
  return p.trim().length > 0 && clean(text).includes(p);
}

export function knownBrand(text: string): { brand: string; domain: string } | null {
  const curated = lookupBrand(text, "");
  if (curated) {
    // Shark and Ninja are separate brands on separate domains.
    if (curated.brand === "Ninja" && hasPhrase(text, "shark") && !hasPhrase(text, "ninja")) {
      return { brand: "Shark", domain: "sharkclean.com" };
    }
    const d = DOMAINS.find((x) => x.brand === curated.brand);
    return { brand: curated.brand, domain: d?.domain ?? "" };
  }
  const sorted = [...DOMAINS].sort((a, b) => b.brand.length - a.brand.length);
  return sorted.find((d) => hasPhrase(text, d.brand)) ?? null;
}

export function curatedBrand(brand: string): BrandRegistrationEntry | null {
  if (!brand.trim()) return null;
  const exact = BRAND_REGISTRATION_TABLE.find(
    (e) => brandKey(e.brand) === brandKey(brand)
  );
  return exact ?? lookupBrand(brand, "");
}

export function curatedLink(brand: string): LinkResult | null {
  const e = curatedBrand(brand);
  if (e?.verified && e.url) {
    if (brandKey(brand) === "shark") return null;
    return {
      registrationUrl: e.url,
      sourceUrl: e.url,
      origin: "curated",
      domain: knownBrand(e.brand)?.domain ?? null,
    };
  }
  return null;
}

export function normalizeDomain(value: unknown): string | null {
  const s = textValue(value, 200).toLowerCase();
  if (!s) return null;
  let d = s;
  try {
    if (s.includes("://")) {
      const u = new URL(s);
      if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
      d = u.hostname;
    }
  } catch {
    return null;
  }
  if (d.startsWith("www.")) d = d.slice(4);
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d)) return null;
  if (/\.(local|localhost|internal|lan|test|invalid|example)$/.test(d)) return null;
  return d;
}

export function officialUrl(value: unknown, domain: string): string | null {
  try {
    const u = new URL(textValue(value, 1500));
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    const h = u.hostname.toLowerCase();
    if (h !== domain && !h.endsWith("." + domain)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: "", lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

export interface IdentityProfile {
  firstName: string;
  lastName: string;
  email: string;
  contact: ContactProfile;
}

export function containsValue(haystack: string, value: string): boolean {
  if (!value.trim()) return false;
  return haystack.toLowerCase().includes(value.trim().toLowerCase());
}

export function modelFromNotes(notes: string): string {
  const pieces = notes.split(" · ");
  for (let i = pieces.length - 1; i >= 0; i--) {
    const p = pieces[i].trim();
    if (/^model(?: number| no\.?)?\s*:/i.test(p)) {
      return p.slice(p.indexOf(":") + 1).trim();
    }
  }
  return "";
}

export function buildPacket(item: TrackedItem, profile: IdentityProfile): RegistrationPacket {
  const label = parseLabelData(item.labelData);
  const known = label.brand ? knownBrand(label.brand) : knownBrand(item.itemName);
  let brand = label.brand || known?.brand || "";
  if (!brand) {
    const storeBrand = lookupBrand("", item.storeName);
    brand = storeBrand?.brand ?? "";
  }
  return {
    firstName: profile.firstName,
    lastName: profile.lastName,
    email: profile.email,
    ...profile.contact,
    brand,
    productName: item.itemName,
    productType: item.category && item.category !== "General" ? item.category : "",
    modelNumber: label.modelNumber || modelFromNotes(item.notes),
    // The item's serial field is the user's latest saved value.
    serialNumber: item.serialNumber?.trim() || "",
    manufactureDate: label.manufactureDate,
    purchaseDate: item.purchaseDate,
    store: item.storeName,
    price: Number.isFinite(item.price)
      ? (item.price * Math.max(1, item.quantity)).toFixed(2)
      : "",
    orderNumber: item.orderNumber ?? "",
  };
}

export function encodePacket(p: RegistrationPacket): string {
  const f: Record<string, string> = {};
  for (const [key] of PACKET_FIELDS) if (p[key]) f[key] = p[key];
  return JSON.stringify({ rv: 1, f });
}

export function packetFragment(url: string, p: RegistrationPacket): string {
  const bytes = new TextEncoder().encode(encodePacket(p));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const b64 = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const u = new URL(url);
  u.hash = "rv=" + b64;
  return u.toString();
}

export function normalizeLabel(v: unknown, normalizeConfidence = true): LabelResult["fields"] {
  const o = objectValue(v);
  const out = {} as LabelResult["fields"];
  for (const [key] of LABEL_FIELDS) {
    const f = objectValue(o[key]);
    let value = textValue(f.value, 160);
    if (/^(n\/?a|unknown|not visible|not readable|unreadable|null|none)$/i.test(value)) value = "";
    let confidence = typeof f.confidence === "number" && Number.isFinite(f.confidence)
      ? f.confidence
      : 0;
    if (normalizeConfidence && confidence > 1 && confidence <= 100) confidence /= 100;
    confidence = Math.max(0, Math.min(1, confidence));
    out[key] = { value: value || null, confidence: value ? confidence : 0 };
  }
  return out;
}

/** Heuristic parser for on-device OCR. Only explicitly labeled values are used. */
export function parseProductLabel(text: string, confidence = 70): LabelResult["fields"] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const values: Record<LabelKey, string> = {
    brand: "", modelNumber: "", serialNumber: "", manufactureDate: "",
  };
  const serial = /(?:^|[\s|;,])(?:serial(?:\s*(?:number|no\.?|num\.?))?|s\s*\/\s*n|sn|ser\.?\s*(?:no\.?|#))\s*(?:[#:=\-]\s*|\s+|$)/i;
  const model = /(?:^|[\s|;,])(?:model(?:\s*(?:number|no\.?|num\.?))?|mod(?:el)?\.?\s*no\.?|m\s*\/\s*n|p\/n)\s*(?:[#:=\-]\s*|\s+|$)/i;
  const brand = /(?:^|[\s|;,])(?:brand|manufacturer|mfr\.?|make)\s*(?:[#:=]\s*|\s+)/i;
  const date = /(?:^|[\s|;,])(?:manufactur(?:e|ed|ing)(?:\s*(?:date|in|on))?|mfg\.?(?:\s*date)?|mfd\.?(?:\s*date)?|date\s*of\s*(?:manufacture|production)|production\s*date|dom)\s*(?:[#:=]\s*|\s+)/i;

  const segmentEnd = /\s+(?=(?:serial\b|s\s*\/\s*n\b|sn\b|model\b|m\s*\/\s*n\b|mfg\b|mfd\b|manufactur|brand\b|input\b|voltage\b|made\s+in\b))/i;
  const find = (re: RegExp): string => {
    for (let i = 0; i < lines.length; i++) {
      const line = " " + lines[i];
      const m = re.exec(line);
      if (!m) continue;
      let rest = line.slice(m.index + m[0].length).trim();
      if (!rest || /^[:#=]+$/.test(rest)) rest = lines[i + 1] ?? "";
      rest = rest.replace(/^[:#=\s]+/, "").split("|")[0].split(segmentEnd)[0].trim();
      if (rest) return rest;
    }
    return "";
  };
  const identifier = (s: string): string => {
    const token = (s.split(/\s+/)[0] ?? "").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
    if (token.length < 2 || token.length > 60) return "";
    if (/^(number|no|unknown|serial|model|none|null|n\/a|date|input)$/i.test(token)) return "";
    if (!/[0-9]/.test(token)) return "";
    return token;
  };
  values.serialNumber = identifier(find(serial));
  values.modelNumber = identifier(find(model));

  const explicitBrand = find(brand);
  if (explicitBrand) {
    const known = knownBrand(explicitBrand);
    values.brand = known?.brand ?? explicitBrand.slice(0, 80);
  } else {
    for (const line of lines) {
      const known = knownBrand(line);
      if (known) {
        values.brand = known.brand;
        break;
      }
    }
  }

  const dateText = find(date);
  if (dateText) {
    const m = dateText.match(
      /(?:\d{4}[-/.]\d{1,2}(?:[-/.]\d{1,2})?|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-/.]\d{4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:\d{1,2},?\s+)?\d{4}|\b(?:19|20)\d{2}\b)/i
    );
    if (m) values.manufactureDate = m[0];
  }
  const c = Math.max(0, Math.min(1, confidence / 100));
  const out = {} as LabelResult["fields"];
  for (const [key] of LABEL_FIELDS) {
    out[key] = { value: values[key] || null, confidence: values[key] ? c : 0 };
  }
  return out;
}

export function isHttpPacketUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}
