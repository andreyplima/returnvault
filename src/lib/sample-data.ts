import { addDays, addMonths, todayIso } from "./dates";
import type { ReminderPreference, TrackedItem } from "./types";

/**
 * Generates realistic FAKE demo receipts relative to the current date so
 * return countdowns and urgency indicators are always live and testable.
 * Never contains real customer or personal data.
 */
export function buildDemoItems(referenceDate: string = todayIso()): TrackedItem[] {
  const mk = (params: {
    id: string;
    storeName: string;
    orderNumber: string;
    itemName: string;
    category: string;
    price: number;
    quantity?: number;
    daysAgo: number;
    returnWindowDays: number;
    warrantyMonths: number;
    status?: TrackedItem["status"];
    sourceType: TrackedItem["sourceType"];
    receiptImageUrl: string;
    receiptFileName: string;
    notes?: string;
    serialNumber?: string;
    labelData?: string;
    registrationNeeded?: TrackedItem["registrationNeeded"];
    registrationDeadlineDays?: number;
    registrationUrl?: string;
    registrationStatus?: TrackedItem["registrationStatus"];
    registeredDaysAgo?: number;
  }): TrackedItem => {
    const purchaseDate = addDays(referenceDate, -params.daysAgo);
    return {
      id: params.id,
      storeName: params.storeName,
      orderNumber: params.orderNumber,
      itemName: params.itemName,
      category: params.category,
      price: params.price,
      quantity: params.quantity ?? 1,
      purchaseDate,
      returnWindowDays: params.returnWindowDays,
      returnDeadline: addDays(purchaseDate, params.returnWindowDays),
      warrantyMonths: params.warrantyMonths,
      warrantyEndDate: addMonths(purchaseDate, params.warrantyMonths),
      status: params.status ?? "ACTIVE",
      sourceType: params.sourceType,
      receiptImageUrl: params.receiptImageUrl,
      receiptFileName: params.receiptFileName,
      notes: params.notes ?? "",
      createdAt: `${purchaseDate}T15:30:00.000Z`,
      serialNumber: params.serialNumber ?? null,
      labelData: params.labelData ?? null,
      registrationNeeded: params.registrationNeeded ?? null,
      registrationDeadline:
        params.registrationDeadlineDays !== undefined
          ? addDays(purchaseDate, params.registrationDeadlineDays)
          : null,
      registrationUrl: params.registrationUrl ?? null,
      registrationStatus: params.registrationStatus ?? null,
      registeredOn:
        params.registeredDaysAgo !== undefined
          ? addDays(referenceDate, -params.registeredDaysAgo)
          : null,
    };
  };

  return [
    mk({
      id: "demo-bestbuy-xm5",
      storeName: "Best Buy",
      orderNumber: "BBY01-806944210",
      itemName: "Sony WH-1000XM5 Wireless Headphones",
      category: "Audio",
      price: 349.99,
      daysAgo: 13,
      returnWindowDays: 15,
      warrantyMonths: 12,
      sourceType: "photo",
      receiptImageUrl: "/sample-receipts/receipt-bestbuy.svg",
      receiptFileName: "receipt-bestbuy.svg",
      notes: "Original box and carrying case kept in hall closet.",
      serialNumber: "SN-XM5-4471902",
      labelData: JSON.stringify({"brand": "Sony", "modelNumber": "WH-1000XM5", "serialNumber": "SN-XM5-4471902", "manufactureDate": "2026-09"}),
      registrationNeeded: "yes",
      registrationStatus: "not_started",
      registrationDeadlineDays: 16,
      registrationUrl: "https://productregistration.sony.com/",
    }),
    mk({
      id: "demo-apple-watch",
      storeName: "Apple Store",
      orderNumber: "W948271630",
      itemName: "Apple Watch Series 11 GPS 46mm",
      category: "Electronics",
      price: 429.0,
      daysAgo: 9,
      returnWindowDays: 14,
      warrantyMonths: 12,
      sourceType: "photo",
      receiptImageUrl: "/sample-receipts/receipt-apple.svg",
      receiptFileName: "receipt-apple.svg",
      notes: "Testing battery life against daily workouts before deciding.",
      serialNumber: "AW11-GK72Q4",
      registrationNeeded: "no",
      registrationStatus: "not_needed",
    }),
    mk({
      id: "demo-amazon-breville",
      storeName: "Amazon",
      orderNumber: "114-5829104-7721834",
      itemName: "Breville Barista Express Espresso Machine",
      category: "Home",
      price: 699.95,
      daysAgo: 14,
      returnWindowDays: 30,
      warrantyMonths: 24,
      sourceType: "email",
      receiptImageUrl: "/sample-receipts/receipt-amazon.svg",
      receiptFileName: "receipt-amazon.svg",
      notes: "2-year limited appliance warranty; serial registered.",
      serialNumber: "BES870XL-22A0917",
      labelData: JSON.stringify({"brand": "Breville", "modelNumber": "BES870XL", "serialNumber": "BES870XL-22A0917", "manufactureDate": ""}),
      registrationNeeded: "yes",
      registrationStatus: "registered",
      registeredDaysAgo: 12,
      registrationUrl: "https://www.breville.com/en-us/product-registration",
    }),
    mk({
      id: "demo-homedepot-dewalt",
      storeName: "Home Depot",
      orderNumber: "WM48291053",
      itemName: "DeWalt 20V MAX Brushless Drill Kit",
      category: "Tools",
      price: 199.0,
      daysAgo: 24,
      returnWindowDays: 90,
      warrantyMonths: 36,
      sourceType: "photo",
      receiptImageUrl: "/sample-receipts/receipt-homedepot.svg",
      receiptFileName: "receipt-homedepot.svg",
      notes: "Thermal receipt scanned right after checkout so ink never fades.",
      serialNumber: "DW-DCD791-88301",
      labelData: JSON.stringify({"brand": "DeWalt", "modelNumber": "DCD791D2", "serialNumber": "DW-DCD791-88301", "manufactureDate": "2026-08"}),
      registrationNeeded: "yes",
      registrationStatus: "not_started",
      registrationUrl: "https://www.dewalt.com/en-us/resources/my-dewalt",
    }),
    mk({
      id: "demo-costco-monitor",
      storeName: "Costco Wholesale",
      orderNumber: "CST-70492815",
      itemName: 'LG 27" UltraFine 4K IPS Monitor',
      category: "Electronics",
      price: 379.99,
      daysAgo: 104,
      returnWindowDays: 90,
      warrantyMonths: 24,
      sourceType: "photo",
      receiptImageUrl: "/sample-receipts/receipt-costco.svg",
      receiptFileName: "receipt-costco.svg",
      notes: "Return window closed; Costco 2nd-year electronics warranty active.",
    }),
    mk({
      id: "demo-rei-jacket",
      storeName: "REI Co-op",
      orderNumber: "REI-66109428",
      itemName: "Patagonia Torrentshell 3L Rain Jacket",
      category: "Apparel",
      price: 179.0,
      daysAgo: 38,
      returnWindowDays: 365,
      warrantyMonths: 12,
      status: "RETURNED",
      sourceType: "email",
      receiptImageUrl: "/sample-receipts/receipt-rei.svg",
      receiptFileName: "receipt-rei.svg",
      notes: "Returned in-store for size exchange; refund confirmed.",
    }),
  ];
}

export function parseLeadDaysEnv(
  raw: string | undefined = process.env.NEXT_PUBLIC_REMINDER_DEFAULT_LEAD_DAYS ??
    process.env.REMINDER_DEFAULT_LEAD_DAYS
): number[] {
  if (!raw || !raw.trim()) return [7, 3, 1];
  const parsed = raw
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0);
  return parsed.length > 0 ? parsed : [7, 3, 1];
}

export const DEFAULT_REMINDER_PREFS: ReminderPreference = {
  email: "demo.user@example.com",
  emailEnabled: true,
  inAppEnabled: true,
  leadDays: parseLeadDaysEnv(),
  warrantyNoticeDays: 30,
  dismissedIds: [],
};

export const SAMPLE_ORDER_EMAIL = `From: Amazon.com <auto-confirm@amazon.com>
Subject: Your Amazon.com order #112-9048172-3318490

Hello Jordan Demo,
Thank you for ordering from Amazon.com on December 24, 2026.

Order #112-9048172-3318490

Items Ordered:
- Anker Prime 27,650mAh Portable Power Bank $129.99
- Anker 240W Braided USB-C Charging Cable (Qty: 2) $18.99

Subtotal: $167.97
Estimated Tax: $13.86
Order Total: $181.83`;

export const SAMPLE_RECEIPT_PHOTO_PATH = "/sample-receipts/sample-target-receipt.svg";
export const SAMPLE_RECEIPT_PHOTO_NAME = "sample-target-receipt.svg";
