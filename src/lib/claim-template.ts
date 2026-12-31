import { composeClaimLetterLocally } from "./claim-writer";
import { formatCurrency, formatShortDate, todayIso } from "./dates";
import { lookupBrand } from "./registration";
import type { ClaimLetterResult, ClaimType, TrackedItem } from "./types";

const SUPPORT: Record<string, string> = {
  Samsung: "https://www.samsung.com/us/support/",
  LG: "https://www.lg.com/us/support",
  Sony: "https://www.sony.com/electronics/support",
  Dyson: "https://www.dyson.com/support",
  Bose: "https://support.bose.com/",
  Breville: "https://www.breville.com/en-us/support",
  "Instant Pot": "https://instantpot.com/pages/contact-us",
  DeWalt: "https://www.dewalt.com/support",
  Milwaukee: "https://www.milwaukeetool.com/Support",
  "GE Appliances": "https://www.geappliances.com/ge/service-and-support/",
  Nikon: "https://www.nikonusa.com/learn-and-explore/service",
  Apple: "https://support.apple.com/",
  KitchenAid: "https://www.kitchenaid.com/contact-us",
  Dell: "https://www.dell.com/support/home/en-us",
  HP: "https://support.hp.com/us-en",
  Lenovo: "https://support.lenovo.com/us/en/",
  Whirlpool: "https://www.whirlpool.com/services.html",
  Ninja: "https://support.ninjakitchen.com/",
  Canon: "https://www.usa.canon.com/support",
  Garmin: "https://support.garmin.com/en-US/",
};

export function getSupportLink(item: Pick<TrackedItem, "itemName" | "storeName">): { brand: string; url: string } | null {
  const brand = lookupBrand(item.itemName, item.storeName);
  if (!brand) return null;
  const url = SUPPORT[brand.brand];
  return url ? { brand: brand.brand, url } : null;
}

export function composeClaimTemplate(
  item: TrackedItem,
  claimType: ClaimType,
  issueDescription: string,
  customerName: string,
  referenceDate = todayIso()
): ClaimLetterResult {
  if (claimType !== "warranty") {
    return composeClaimLetterLocally({
      item: {
        ...item,
        hasReceiptCopy: Boolean(item.receiptImageUrl || item.receiptImagePath),
      },
      claimType,
      issueDescription,
      customerName,
      referenceDate,
    });
  }

  const support = getSupportLink(item);
  const qty = Math.max(1, item.quantity || 1);
  const details = ["Product: " + item.itemName];
  if (item.serialNumber?.trim()) {
    details.push("Model / serial number: " + item.serialNumber.trim());
  }
  const model = item.notes
    ?.split(" · ")
    .find((n) => n.startsWith("Model: "))
    ?.slice("Model: ".length)
    .trim();
  if (model && model !== item.serialNumber?.trim()) details.push("Model: " + model);
  if (item.storeName) details.push("Purchased from: " + item.storeName);
  if (item.purchaseDate) details.push("Purchase date: " + formatShortDate(item.purchaseDate));
  if (item.orderNumber) details.push("Order or receipt number: " + item.orderNumber);
  if (item.price > 0) {
    details.push(
      "Price: " +
        (qty > 1
          ? qty + " × " + formatCurrency(item.price) + " (" + formatCurrency(item.price * qty) + " total)"
          : formatCurrency(item.price))
    );
  }
  if (item.warrantyEndDate) {
    details.push("Warranty end date: " + formatShortDate(item.warrantyEndDate));
  }

  let coverage =
    "I do not have a warranty end date recorded. Please confirm whether this product is covered.";
  if (item.warrantyEndDate) {
    coverage =
      referenceDate <= item.warrantyEndDate
        ? "According to my records, this product is still within its warranty period."
        : "I understand that my recorded warranty period may have ended. Please confirm the warranty status and any available service options.";
  }

  const lines = [
    formatShortDate(referenceDate),
    "",
    "Dear " + (support ? support.brand : item.storeName || "Customer") + " Support Team,",
    "",
    "I am writing to request warranty service for the following product.",
    "",
    ...details,
    "",
    "Description of the issue:",
    issueDescription.trim() || "[Describe the problem and when it started]",
    "",
    coverage,
    "",
    "Please let me know whether you can repair or replace the product, and tell me any troubleshooting steps, shipping instructions, or documents you need." +
      (item.receiptImageUrl || item.receiptImagePath
        ? " I have saved a copy of my receipt and can provide it as proof of purchase."
        : ""),
    ...(support ? ["", support.brand + " support: " + support.url] : []),
    "",
    "Thank you for your time and assistance.",
    "",
    "Sincerely,",
    customerName.trim() || "[Your name]",
  ];
  return {
    subject:
      "Warranty claim: " +
      item.itemName +
      (item.orderNumber ? " (Order " + item.orderNumber + ")" : ""),
    body: lines.join(String.fromCharCode(10)),
    engine: "local-composer",
  };
}
