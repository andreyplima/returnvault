import { todayIso } from "./dates";
import {
  inferCategoryAndWarranty,
  matchRetailerPolicy,
  chooseReturnWindow,
  findPrintedReturnDays,
} from "./retailers";
import { suggestRegistrationForNewItem } from "./registration";
import { SAMPLE_RECEIPT_PHOTO_NAME } from "./sample-data";
import type { ExtractedLineItem, ExtractedReceipt } from "./types";

const MONTHS: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

const SKIP_LINE_RE =
  /^(subtotal|sub-total|tax|sales tax|estimated tax|shipping|delivery|total|order total|grand total|discount|promo|savings|visa|mastercard|amex|card ending|balance|change due|payment)/i;

function extractDateFromText(text: string): string {
  const isoMatch = text.match(/\b(202[4-9]-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  const namedMatch = text.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(202[4-9])\b/i
  );
  if (namedMatch) {
    const mm = MONTHS[namedMatch[1].toLowerCase()];
    const dd = namedMatch[2].padStart(2, "0");
    return `${namedMatch[3]}-${mm}-${dd}`;
  }

  const slashMatch = text.match(/\b(\d{1,2})\/(\d{1,2})\/(202[4-9])\b/);
  if (slashMatch) {
    const mm = slashMatch[1].padStart(2, "0");
    const dd = slashMatch[2].padStart(2, "0");
    return `${slashMatch[3]}-${mm}-${dd}`;
  }

  // Never guess: a wrong purchase date means a wrong return deadline.
  return "";
}

function extractOrderNumber(text: string): string {
  // Require at least one digit so English words like "confirmation" are never matched as order IDs
  const patterns = [
    /(?:order|confirmation|receipt|invoice)\s*(?:#|number|no\.?|id)?[:\s#-]+((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{4,22})\b/i,
    /#\s*((?=[A-Z0-9-]*\d)[A-Z0-9]{3,}-[A-Z0-9-]{4,})\b/i,
  ];
  for (const re of patterns) {
    const match = text.match(re);
    if (match?.[1]) return match[1].trim();
  }
  return "";
}

function extractStoreName(text: string): string {
  // 1. Check explicit sender/subject/merchant header lines BEFORE scanning item names
  //    so an Amazon order containing an "Apple AirTag" resolves to Amazon, not Apple Store.
  const fromLine = text.match(/^From:\s*(.+)$/im);
  if (fromLine?.[1]) {
    const fromPolicy = matchRetailerPolicy(fromLine[1]);
    if (fromPolicy) return fromPolicy.canonicalName;
    const clean = fromLine[1].replace(/<[^>]*>/g, "").replace(/["<>]/g, "").trim();
    if (clean && !clean.includes("@")) return clean;
  }

  const subjectLine = text.match(/^Subject:\s*(.+)$/im);
  if (subjectLine?.[1]) {
    const subjectPolicy = matchRetailerPolicy(subjectLine[1]);
    if (subjectPolicy) return subjectPolicy.canonicalName;
  }

  const thankYou = text.match(
    /thank you for (?:shopping|ordering) (?:at|with|from)\s+([A-Za-z0-9 &'.-]{2,36})/i
  );
  if (thankYou?.[1]) {
    const candidate = thankYou[1].trim().replace(/[.!,]+$/, "");
    const tyPolicy = matchRetailerPolicy(candidate);
    return tyPolicy ? tyPolicy.canonicalName : candidate;
  }

  // 2. Scan only non-item header lines (lines without trailing dollar prices) before full text
  const headerOnlyText = text
    .split(/\r?\n/)
    .filter((ln) => !/\$\d/.test(ln))
    .slice(0, 8)
    .join("\n");
  const headerPolicy = matchRetailerPolicy(headerOnlyText);
  if (headerPolicy) return headerPolicy.canonicalName;

  const firstLine = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 2 && l.length < 40 && !l.includes("@") && !/\$\d/.test(l));
  if (firstLine) {
    const flPolicy = matchRetailerPolicy(firstLine);
    return flPolicy ? flPolicy.canonicalName : firstLine;
  }

  return "Retail Store";
}

function extractItemsFromEmail(text: string, storeName: string): ExtractedLineItem[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const items: ExtractedLineItem[] = [];

  for (const line of lines) {
    if (!line || SKIP_LINE_RE.test(line)) continue;
    const priceMatch = line.match(/\$([0-9]{1,4}(?:,[0-9]{3})*\.[0-9]{2})\s*$/);
    if (!priceMatch) continue;

    const rawPrice = Number(priceMatch[1].replace(/,/g, ""));
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;

    let namePart = line
      .slice(0, priceMatch.index)
      .replace(/^[-•*]\s*/, "")
      .replace(/[\s—–|.:-]+$/, "")
      .trim();

    if (!namePart || SKIP_LINE_RE.test(namePart)) continue;

    let quantity = 1;
    const qtyPrefix = namePart.match(/^(\d+)\s*[xX×]\s+(.+)$/);
    // Require explicit "Qty: 2", "(Qty 2)", or parenthesized "(x2)" so product model numbers like "Insta360 X4" are never parsed as 4 units
    const qtySuffix = namePart.match(
      /^(.+?)\s+(?:\(\s*(?:qty[:\s]*|[xX×]\s*)(\d+)\s*\)|qty[:\s]+(\d+))$/i
    );
    if (qtyPrefix) {
      quantity = Math.max(1, Number(qtyPrefix[1]));
      namePart = qtyPrefix[2].trim();
    } else if (qtySuffix) {
      namePart = qtySuffix[1].trim();
      quantity = Math.max(1, Number(qtySuffix[2] ?? qtySuffix[3]));
    }

    const inferred = inferCategoryAndWarranty(namePart, storeName);
    items.push({
      itemName: namePart,
      category: inferred.category,
      price: rawPrice,
      quantity,
      suggestedWarrantyMonths: inferred.warrantyMonths,
      warrantyReason: inferred.warrantyReason,
    });
  }

  return items;
}

/**
 * Adds offline registration suggestions from the curated brand table so the
 * helper works without AI. Works for both on-device and AI output.
 */
export function withRegistrationSuggestions(
  receipt: ExtractedReceipt
): ExtractedReceipt {
  return {
    ...receipt,
    items: receipt.items.map((item) => {
      const suggestion = suggestRegistrationForNewItem(
        item.itemName,
        receipt.storeName
      );
      const needed =
        item.registrationNeeded === "yes" || item.registrationNeeded === "no"
          ? item.registrationNeeded
          : suggestion.registrationNeeded;
      const url =
        typeof item.registrationUrl === "string" &&
        /^https?:\/\//i.test(item.registrationUrl)
          ? item.registrationUrl
          : suggestion.registrationUrl;
      return {
        ...item,
        registrationNeeded: needed,
        registrationUrl: url,
      };
    }),
  };
}

export function parseOrderEmailLocally(emailText: string): ExtractedReceipt {
  const storeName = extractStoreName(emailText);
  const orderNumber = extractOrderNumber(emailText);
  const purchaseDate = extractDateFromText(emailText);
  let items = extractItemsFromEmail(emailText, storeName);
  let missingPrice = false;

  if (items.length === 0) {
    const nonSummaryDollar = emailText
      .split(/\r?\n/)
      .filter((ln) => !SKIP_LINE_RE.test(ln.trim()))
      .join("\n")
      .match(/\$([0-9]{1,4}(?:,[0-9]{3})*\.[0-9]{2})/);
    const price = nonSummaryDollar
      ? Number(nonSummaryDollar[1].replace(/,/g, ""))
      : 0;
    missingPrice = price === 0;
    items = [
      {
        itemName: "Purchased Item (edit name)",
        category: "General",
        price,
        quantity: 1,
        suggestedWarrantyMonths: 12,
        warrantyReason: "Default 1-year estimate; update after checking receipt.",
      },
    ];
  }

  const returnSuggestion = chooseReturnWindow(
    findPrintedReturnDays(emailText),
    storeName,
    items.map((item) => item.category)
  );

  return {
    storeName,
    orderNumber,
    purchaseDate,
    suggestedReturnDays: returnSuggestion.days,
    returnPolicyReason: returnSuggestion.reason,
    extractionEngine: "local-parser",
    confidenceNote: missingPrice
      ? "No item price detected in this email. Enter the exact price before saving."
      : purchaseDate
        ? "Read from the pasted email. Review and edit any field before saving."
        : "No purchase date found in this email. Enter it before saving.",
    ...(purchaseDate ? {} : { lowConfidenceFields: ["purchaseDate" as const] }),
    items,
  };
}

export function parseReceiptPhotoLocally(
  fileName: string,
  isSampleDemo = fileName === SAMPLE_RECEIPT_PHOTO_NAME
): ExtractedReceipt {
  // Only populate built-in synthetic demo items when the explicit sample button is clicked
  if (isSampleDemo && fileName === SAMPLE_RECEIPT_PHOTO_NAME) {
    return {
      storeName: "Demo Corner Market",
      orderNumber: "CM-2026-849201",
      purchaseDate: todayIso(),
      suggestedReturnDays: 90,
      returnPolicyReason:
        "The sample receipt states a 90-day return window.",
      extractionEngine: "local-parser",
      confidenceNote:
        "Sample receipt with made-up purchases. Every field is editable.",
      items: [
        {
          itemName: "Cordless Stick Vacuum V-12",
          category: "Home",
          price: 499.99,
          quantity: 1,
          suggestedWarrantyMonths: 24,
          warrantyReason: "The sample receipt states a 2-year limited warranty.",
        },
        {
          itemName: "10-Piece Food Container Set",
          category: "Home",
          price: 44.99,
          quantity: 1,
          suggestedWarrantyMonths: 12,
          warrantyReason: "Standard 1-year household product estimate.",
        },
      ],
    };
  }

  // Fallback for uploaded photos: never invents a date, price, or item
  return {
    storeName: "",
    orderNumber: "",
    purchaseDate: "",
    lowConfidenceFields: ["purchaseDate"],
    suggestedReturnDays: 30,
    returnPolicyReason: "Standard 30-day return window default (edit to match receipt).",
    extractionEngine: "local-parser",
    confidenceNote:
      "Your photo is attached. Enter the store, date, item, and price from the receipt.",
    items: [
      {
        itemName: "",
        category: "General",
        price: 0,
        quantity: 1,
        suggestedWarrantyMonths: 12,
        warrantyReason: "Default 1-year warranty estimate (editable).",
      },
    ],
  };
}
