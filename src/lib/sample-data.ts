import { addDays, addMonths, todayIso } from "./dates";
import { SAMPLE_REGISTRATION_PATH } from "./registration";
import type { ReminderPreference, TrackedItem } from "./types";

/**
 * Generates FAKE demo receipts relative to the current date so return
 * countdowns are always live. Stores and products are made up on purpose: no
 * real brands, customers, or personal data.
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

  const label = (brand: string, modelNumber: string, serialNumber: string, manufactureDate = "") =>
    JSON.stringify({ brand, modelNumber, serialNumber, manufactureDate });

  return [
    mk({
      id: "demo-headphones",
      storeName: "Demo Electronics",
      orderNumber: "DE-806944210",
      itemName: "Wireless Headphones H-100",
      category: "Audio",
      price: 349.99,
      daysAgo: 13,
      returnWindowDays: 15,
      warrantyMonths: 12,
      sourceType: "photo",
      receiptImageUrl: "/sample-receipts/receipt-headphones.svg",
      receiptFileName: "receipt-headphones.svg",
      notes: "Original box and carrying case kept in hall closet.",
      serialNumber: "SN-H100-4471902",
      labelData: label("Demo Audio Co.", "H-100", "SN-H100-4471902", "2026-09"),
      registrationNeeded: "yes",
      registrationStatus: "not_started",
      registrationDeadlineDays: 16,
      registrationUrl: SAMPLE_REGISTRATION_PATH,
    }),
    mk({
      id: "demo-watch",
      storeName: "Demo Gadget Shop",
      orderNumber: "GS-948271630",
      itemName: "Smart Watch W-20",
      category: "Electronics",
      price: 429.0,
      daysAgo: 9,
      returnWindowDays: 14,
      warrantyMonths: 12,
      sourceType: "photo",
      receiptImageUrl: "/sample-receipts/receipt-watch.svg",
      receiptFileName: "receipt-watch.svg",
      notes: "Testing battery life against daily workouts before deciding.",
      serialNumber: "SN-W20-72Q4",
      labelData: label("Demo Watch Co.", "W-20", "SN-W20-72Q4"),
      registrationNeeded: "no",
      registrationStatus: "not_needed",
    }),
    mk({
      id: "demo-espresso",
      storeName: "Demo Online Store",
      orderNumber: "OS-5829104-772",
      itemName: "Espresso Machine E-300",
      category: "Home",
      price: 699.95,
      daysAgo: 14,
      returnWindowDays: 30,
      warrantyMonths: 24,
      sourceType: "email",
      receiptImageUrl: "/sample-receipts/receipt-espresso.svg",
      receiptFileName: "receipt-espresso.svg",
      notes: "2-year limited appliance warranty; serial registered.",
      serialNumber: "SN-E300-22A0917",
      labelData: label("Demo Kitchen Co.", "E-300", "SN-E300-22A0917"),
      registrationNeeded: "yes",
      registrationStatus: "registered",
      registeredDaysAgo: 12,
      registrationUrl: SAMPLE_REGISTRATION_PATH,
    }),
    mk({
      id: "demo-drill",
      storeName: "Demo Hardware",
      orderNumber: "DH-48291053",
      itemName: "Cordless Drill Kit D-18",
      category: "Tools",
      price: 199.0,
      daysAgo: 24,
      returnWindowDays: 90,
      warrantyMonths: 36,
      sourceType: "photo",
      receiptImageUrl: "/sample-receipts/receipt-drill.svg",
      receiptFileName: "receipt-drill.svg",
      notes: "Photographed right after checkout, before the ink could fade.",
      serialNumber: "SN-D18-88301",
      labelData: label("Demo Tool Co.", "D-18", "SN-D18-88301", "2026-08"),
      registrationNeeded: "yes",
      registrationStatus: "not_started",
      registrationUrl: SAMPLE_REGISTRATION_PATH,
    }),
    mk({
      id: "demo-monitor",
      storeName: "Demo Warehouse Club",
      orderNumber: "WC-70492815",
      itemName: '27" 4K Monitor M-27',
      category: "Electronics",
      price: 379.99,
      daysAgo: 104,
      returnWindowDays: 90,
      warrantyMonths: 24,
      sourceType: "photo",
      receiptImageUrl: "/sample-receipts/receipt-monitor.svg",
      receiptFileName: "receipt-monitor.svg",
      notes: "Return window closed; the store's 2-year warranty is still active.",
    }),
    mk({
      id: "demo-jacket",
      storeName: "Demo Outdoor Shop",
      orderNumber: "OD-66109428",
      itemName: "Rain Jacket",
      category: "Apparel",
      price: 179.0,
      daysAgo: 38,
      returnWindowDays: 365,
      warrantyMonths: 12,
      status: "RETURNED",
      sourceType: "email",
      receiptImageUrl: "/sample-receipts/receipt-jacket.svg",
      receiptFileName: "receipt-jacket.svg",
      notes: "Returned in store; refund confirmed.",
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

const SAMPLE_EMAIL_DATE = new Date(
  addDays(todayIso(), -3) + "T12:00:00Z"
).toLocaleDateString("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export const SAMPLE_ORDER_EMAIL = `From: Demo Online Store <orders@demo-store.example>
Subject: Your order #OS-9048172-331

Hello Jordan Demo,
Thank you for ordering from Demo Online Store on ${SAMPLE_EMAIL_DATE}.

Order #OS-9048172-331

Items Ordered:
- 25,000mAh Portable Power Bank $129.99
- 240W Braided USB-C Charging Cable (Qty: 2) $18.99

Subtotal: $167.97
Estimated Tax: $13.86
Order Total: $181.83`;

export const SAMPLE_RECEIPT_PHOTO_PATH = "/sample-receipts/sample-scan.svg";
export const SAMPLE_RECEIPT_PHOTO_NAME = "sample-scan.svg";
