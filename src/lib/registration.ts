import { addDays, daysBetween, formatShortDate } from "./dates";
import { containsPhrase } from "./retailers";
import {
  REGISTRATION_STEPS,
  dueRegistrationStep,
  wantsRegistrationReminder,
} from "./reminder-rules";
import type {
  RegistrationNeeded,
  RegistrationStatus,
  TrackedItem,
} from "./types";

/**
 * Warranty registration helper.
 *
 * Curated list of official brand product-registration pages. Every URL marked
 * "verified" returned HTTP 200 and showed a registration page (or the brand's
 * own "Register machine / Register a tool" entry point) when checked on
 * 2026-12-30. Brands whose pages could not be verified (bot walls, redirects to
 * a homepage, 404s) are listed WITHOUT a URL and fall back to a web search, so
 * ReturnVault never invents a registration link.
 *
 * Some brands require or recommend registration. Requirements differ by brand,
 * product, and country, so the copy stays neutral and links to the brand.
 */

export interface BrandRegistrationEntry {
  brand: string;
  aliases: string[];
  /** Official registration page, only when verified to load. */
  url: string | null;
  verified: boolean;
  /** The brand's own page says registration is optional, so we do not remind. */
  optional?: boolean;
}

export const BRAND_REGISTRATION_TABLE: BrandRegistrationEntry[] = [
  { brand: "Samsung", aliases: ["samsung"], url: "https://www.samsung.com/us/support/register/", verified: true },
  { brand: "LG", aliases: ["lg"], url: "https://www.lg.com/us/support/product-registration", verified: true },
  { brand: "Sony", aliases: ["sony"], url: "https://productregistration.sony.com/", verified: true },
  { brand: "Dyson", aliases: ["dyson"], url: "https://www.dyson.com/registration", verified: true },
  { brand: "Bose", aliases: ["bose"], url: "https://www.bose.com/product-registration", verified: true },
  { brand: "Breville", aliases: ["breville"], url: "https://www.breville.com/en-us/product-registration", verified: true },
  { brand: "Instant Pot", aliases: ["instant pot", "instant brands", "instant vortex"], url: "https://instantpot.com/pages/register", verified: true },
  { brand: "DeWalt", aliases: ["dewalt", "de walt"], url: "https://www.dewalt.com/en-us/resources/my-dewalt", verified: true },
  { brand: "Milwaukee", aliases: ["milwaukee"], url: "https://www.milwaukeetool.com/Support/Registration-and-Warranty", verified: true, optional: true },
  { brand: "GE Appliances", aliases: ["ge appliances", "ge profile", "ge cafe", "ge"], url: "https://www.geappliances.com/register", verified: true },
  { brand: "Nikon", aliases: ["nikon"], url: "https://www.nikonusa.com/register", verified: true },
  // Known brands whose official registration page could not be verified from
  // our checker (blocked by bot protection, redirected, or not found).
  { brand: "Apple", aliases: ["apple", "iphone", "ipad", "macbook", "airpods"], url: null, verified: false },
  { brand: "KitchenAid", aliases: ["kitchenaid", "kitchen aid"], url: null, verified: false },
  { brand: "Dell", aliases: ["dell"], url: null, verified: false },
  { brand: "HP", aliases: ["hp", "hewlett packard"], url: null, verified: false },
  { brand: "Lenovo", aliases: ["lenovo", "thinkpad"], url: null, verified: false },
  { brand: "Whirlpool", aliases: ["whirlpool"], url: null, verified: false },
  { brand: "Ninja", aliases: ["ninja", "sharkninja", "shark"], url: null, verified: false },
  { brand: "Canon", aliases: ["canon"], url: null, verified: false },
  { brand: "Garmin", aliases: ["garmin"], url: null, verified: false },
];

export const REGISTRATION_NEUTRAL_NOTE =
  "Some brands require or recommend registration. Check the brand's page for its terms.";

/** Finds a known brand in the item name first, then the store name. */
export function lookupBrand(
  itemName: string,
  storeName = ""
): BrandRegistrationEntry | null {
  for (const source of [itemName, storeName]) {
    const text = (source ?? "").toLowerCase();
    if (!text.trim()) continue;
    for (const entry of BRAND_REGISTRATION_TABLE) {
      if (entry.aliases.some((alias) => containsPhrase(text, alias))) {
        return entry;
      }
    }
  }
  return null;
}

export function brandSearchUrl(brandOrItem: string): string {
  const q = (brandOrItem.trim() || "product") + " product registration";
  return "https://www.google.com/search?q=" + encodeURIComponent(q.replace(/\s+/g, " "));
}

/** Guesses a brand-like label for unknown products (first word of the item name). */
export function guessBrandLabel(itemName: string, storeName = ""): string {
  const first = itemName.trim().split(/\s+/)[0] ?? "";
  if (first && !/^\d/.test(first)) return first;
  return storeName.trim() || "product";
}

/**
 * Practice registration form that ships with the app. Sample purchases use it
 * because their brands are made up. Nothing typed there is sent anywhere.
 */
export const SAMPLE_REGISTRATION_PATH = "/sample-registration.html";

export function isHttpUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/** Purchase date + N days (N must be a positive number). */
export function computeRegistrationDeadline(
  purchaseDate: string,
  daysAfterPurchase: number
): string | null {
  if (!Number.isFinite(daysAfterPurchase) || daysAfterPurchase <= 0) return null;
  return addDays(purchaseDate, Math.round(daysAfterPurchase));
}

export interface RegistrationInfo {
  needed: RegistrationNeeded;
  status: RegistrationStatus;
  deadline: string | null;
  daysLeft: number | null;
  registeredOn: string | null;
  brand: string | null;
  brandKnown: boolean;
  url: string;
  urlKind: "saved" | "brand" | "search";
  /** True when the item still needs the owner to register it. */
  pending: boolean;
  label: string;
  countdownLabel: string;
}

function plural(n: number, word: string): string {
  return n + " " + (n === 1 ? word : word + "s");
}

export function getRegistrationInfo(
  item: TrackedItem,
  referenceDate: string
): RegistrationInfo {
  const brandEntry = lookupBrand(item.itemName, item.storeName);
  const needed: RegistrationNeeded = item.registrationNeeded ?? "unknown";
  let status: RegistrationStatus = item.registrationStatus ?? "not_started";
  if (item.status === "RETURNED" && status === "not_started") status = "not_needed";
  if (needed === "no" && status === "not_started") status = "not_needed";

  const deadline = item.registrationDeadline || null;
  const daysLeft = deadline ? daysBetween(referenceDate, deadline) : null;

  let url: string;
  let urlKind: RegistrationInfo["urlKind"];
  if (item.registrationUrl === SAMPLE_REGISTRATION_PATH || isHttpUrl(item.registrationUrl)) {
    url = item.registrationUrl as string;
    urlKind = "saved";
  } else if (brandEntry?.url) {
    url = brandEntry.url;
    urlKind = "brand";
  } else {
    url = brandSearchUrl(
      brandEntry?.brand ?? guessBrandLabel(item.itemName, item.storeName)
    );
    urlKind = "search";
  }

  const pending = status === "not_started";

  let label: string;
  if (status === "registered") {
    label = item.registeredOn
      ? "Registered " + formatShortDate(item.registeredOn)
      : "Registered";
  } else if (status === "not_needed") {
    label = "Registration not needed";
  } else if (needed === "yes") {
    label = "Registration needed";
  } else {
    label = "Registration: check brand";
  }

  let countdownLabel: string;
  if (status !== "not_started") {
    countdownLabel = label;
  } else if (daysLeft === null) {
    countdownLabel = "No registration deadline saved";
  } else if (daysLeft < 0) {
    countdownLabel =
      "Registration deadline passed " + plural(Math.abs(daysLeft), "day") + " ago";
  } else if (daysLeft === 0) {
    countdownLabel = "Register by today";
  } else {
    countdownLabel = plural(daysLeft, "day") + " left to register";
  }

  return {
    needed,
    status,
    deadline,
    daysLeft,
    registeredOn: item.registeredOn ?? null,
    brand: brandEntry?.brand ?? null,
    brandKnown: Boolean(brandEntry),
    url,
    urlKind,
    pending,
    label,
    countdownLabel,
  };
}

export function countPendingRegistrations(
  items: TrackedItem[],
  referenceDate: string
): number {
  return items.filter((item) => getRegistrationInfo(item, referenceDate).pending)
    .length;
}

export interface RegistrationReminderHit {
  /** Date the reminder refers to (deadline, or the reminder day when no deadline). */
  date: string;
  daysLeft: number;
  occurrence: number | null;
}

/**
 * Registration reminder schedule.
 * - With a deadline: same lead-day buckets as return reminders, before the deadline.
 * - Without a deadline: 3 days after purchase, then weekly, up to 4 times
 *   (purchase + 3, +10, +17, +24 days). Each one stays listed for its week.
 * - Applies to items marked as needing registration, items with a saved
 *   deadline, and items that have a registration page (see reminder-rules).
 */
export function getRegistrationReminderHit(
  item: TrackedItem,
  referenceDate: string,
  leadDays: number[],
  matchesLeadDays: (daysLeft: number, leadDays: number[]) => boolean
): RegistrationReminderHit | null {
  const info = getRegistrationInfo(item, referenceDate);
  if (
    !wantsRegistrationReminder({
      needed: info.needed,
      status: info.status,
      deadline: info.deadline,
      url: item.registrationUrl,
    })
  ) {
    return null;
  }

  if (info.deadline) {
    const daysLeft = daysBetween(referenceDate, info.deadline);
    if (daysLeft >= 0 && matchesLeadDays(daysLeft, leadDays)) {
      return { date: info.deadline, daysLeft, occurrence: null };
    }
    return null;
  }

  const sincePurchase = daysBetween(item.purchaseDate, referenceDate);
  const step = dueRegistrationStep(sincePurchase);
  if (step === null) return null;
  return {
    date: addDays(item.purchaseDate, REGISTRATION_STEPS[step - 1]),
    daysLeft: 0,
    occurrence: step,
  };
}

/** Model number from the reviewed label, or from the "Model:" note. */
export function getItemModel(item: Pick<TrackedItem, "labelData" | "notes">): string {
  try {
    const label = item.labelData ? JSON.parse(item.labelData) : null;
    if (label && typeof label.modelNumber === "string" && label.modelNumber.trim()) {
      return label.modelNumber.trim();
    }
  } catch {
    // Ignore malformed older data.
  }
  const note = (item.notes ?? "")
    .split(" · ")
    .find((part) => /^model(?: number| no\.?)?\s*:/i.test(part.trim()));
  return note ? note.slice(note.indexOf(":") + 1).trim() : "";
}

export interface RegistrationDetailRow {
  key: string;
  label: string;
  value: string;
}

export function buildRegistrationDetails(
  item: TrackedItem,
  owner: { name: string; email: string }
): RegistrationDetailRow[] {
  const rows: RegistrationDetailRow[] = [
    { key: "owner", label: "Owner name", value: owner.name.trim() },
    { key: "email", label: "Email", value: owner.email.trim() },
    { key: "product", label: "Product", value: item.itemName },
    {
      key: "model",
      label: "Model number",
      value: getItemModel(item),
    },
    {
      key: "serial",
      label: "Serial number",
      value: (item.serialNumber ?? "").trim(),
    },
    { key: "store", label: "Store", value: item.storeName },
    {
      key: "purchaseDate",
      label: "Purchase date",
      value: formatShortDate(item.purchaseDate),
    },
    {
      key: "price",
      label: "Price",
      value: "$" + (item.price * Math.max(1, item.quantity)).toFixed(2),
    },
  ];
  if (item.orderNumber) {
    rows.push({ key: "order", label: "Order #", value: item.orderNumber });
  }
  return rows;
}

export function formatRegistrationDetailsText(
  rows: RegistrationDetailRow[]
): string {
  return rows
    .filter((row) => row.value)
    .map((row) => row.label + ": " + row.value)
    .join("\n");
}

/** Suggestion applied to newly saved items when no registration info was set. */
export function suggestRegistrationForNewItem(
  itemName: string,
  storeName: string
): { registrationNeeded: RegistrationNeeded; registrationUrl: string | null } {
  const brand = lookupBrand(itemName, storeName);
  return {
    registrationNeeded: brand?.optional ? "no" : "unknown",
    registrationUrl: brand?.url ?? null,
  };
}
