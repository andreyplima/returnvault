import { formatCurrency, formatShortDate, getReturnCountdown, getWarrantyStatus, todayIso } from "./dates";
import type { ClaimLetterResult, ClaimType } from "./types";

export interface ClaimItemInput {
  itemName: string;
  storeName: string;
  orderNumber: string;
  price: number;
  quantity: number;
  purchaseDate: string;
  returnWindowDays: number;
  returnDeadline: string;
  warrantyMonths: number;
  warrantyEndDate: string | null;
  hasReceiptCopy?: boolean;
  status?: "ACTIVE" | "RETURNED" | "KEPT" | "CLAIMED";
}

export interface ClaimDraftInput {
  item: ClaimItemInput;
  claimType: ClaimType;
  issueDescription: string;
  customerName: string;
  referenceDate?: string;
}

export function composeClaimLetterLocally({
  item,
  claimType,
  issueDescription,
  customerName,
  referenceDate = todayIso(),
}: ClaimDraftInput): ClaimLetterResult {
  const signer = customerName.trim() || "Customer";
  const hasReceipt = Boolean(item.hasReceiptCopy);
  const orderRef = item.orderNumber
    ? `Order #${item.orderNumber}`
    : hasReceipt
      ? "archived receipt copy"
      : `purchased ${formatShortDate(item.purchaseDate)}`;
  const qty = Math.max(1, item.quantity);
  const totalAmount = item.price * qty;
  const priceLabel =
    qty > 1
      ? `${qty} × ${formatCurrency(item.price)} (${formatCurrency(totalAmount)} total)`
      : formatCurrency(totalAmount);
  const purchaseLabel = formatShortDate(item.purchaseDate);
  const deadlineLabel = formatShortDate(item.returnDeadline);
  const trimmedNote = issueDescription.trim();

  const probeTracked = {
    id: "claim-probe",
    storeName: item.storeName,
    orderNumber: item.orderNumber,
    itemName: item.itemName,
    category: "General",
    price: item.price,
    quantity: qty,
    purchaseDate: item.purchaseDate,
    returnWindowDays: item.returnWindowDays,
    returnDeadline: item.returnDeadline,
    warrantyMonths: item.warrantyMonths,
    warrantyEndDate: item.warrantyEndDate,
    status: item.status ?? "ACTIVE",
    sourceType: "email" as const,
    receiptImageUrl: hasReceipt ? "present" : null,
    receiptFileName: null,
    notes: "",
    createdAt: `${item.purchaseDate}T00:00:00.000Z`,
  };
  const countdown = getReturnCountdown(probeTracked, referenceDate);
  const warranty = getWarrantyStatus(probeTracked, referenceDate);
  const receiptLine = hasReceipt
    ? "I have my saved receipt copy ready to share if verification is needed."
    : item.orderNumber
      ? `My order number (${item.orderNumber}) is included above for lookup.`
      : "Please let me know what purchase verification details would be helpful.";

  if (claimType === "warranty") {
    const warrantyFact =
      item.warrantyMonths <= 0 || !item.warrantyEndDate
        ? "No manufacturer warranty term is currently recorded on my purchase entry; please confirm whether manufacturer or retailer warranty support applies."
        : warranty.active
          ? `According to my purchase record, the product is within its ${item.warrantyMonths}-month warranty period through ${formatShortDate(item.warrantyEndDate)}.`
          : `My recorded ${item.warrantyMonths}-month warranty period ended on ${formatShortDate(item.warrantyEndDate)}; please let me know whether repair or paid service options are available.`;

    const subject = `Warranty service inquiry: ${item.itemName} (${orderRef})`;
    const body = [
      `Hello ${item.storeName} Support Team,`,
      ``,
      `I am writing regarding warranty support for my ${item.itemName} (${priceLabel}), purchased on ${purchaseLabel} (${orderRef}).`,
      ``,
      warrantyFact,
      ...(trimmedNote ? [``, `Issue details: ${trimmedNote}`] : []),
      ``,
      `${receiptLine} Please let me know the required diagnostic details and next steps.`,
      ``,
      `Thank you for your help,`,
      signer,
    ].join("\n");

    return { subject, body, engine: "local-composer" };
  }

  // If user selects "return" after the return window already closed, never falsely claim it is open
  if (claimType === "exception" || !countdown.isOpen) {
    const windowClause = countdown.isOpen
      ? `The standard ${item.returnWindowDays}-day return window runs through ${deadlineLabel}.`
      : `I see that the standard ${item.returnWindowDays}-day return window ended on ${deadlineLabel}.`;
    const subject = `Courtesy return inquiry: ${item.itemName} (${orderRef})`;
    const body = [
      `Hello ${item.storeName} Customer Care,`,
      ``,
      `I am reaching out regarding my ${item.itemName} (${priceLabel}), purchased on ${purchaseLabel} (${orderRef}).`,
      ``,
      `${windowClause} ${
        trimmedNote
          ? trimmedNote
          : "I would appreciate knowing whether a courtesy return or store credit option is available."
      }`,
      ``,
      `${receiptLine} Thank you for considering this request.`,
      ``,
      `Best regards,`,
      signer,
    ].join("\n");

    return { subject, body, engine: "local-composer" };
  }

  const subject = `Return and refund request: ${item.itemName} (${orderRef})`;
  const body = [
    `Hello ${item.storeName} Support Team,`,
    ``,
    `I would like to initiate a return and refund to my original payment method for ${item.itemName} (${priceLabel}), purchased on ${purchaseLabel} (${orderRef}).`,
    ``,
    `This request is within your ${item.returnWindowDays}-day return window (through ${deadlineLabel}).${
      trimmedNote ? ` Reason for return: ${trimmedNote}` : ""
    }`,
    ``,
    `${receiptLine} Please send the return authorization or shipping instructions at your earliest convenience.`,
    ``,
    `Thank you,`,
    signer,
  ].join("\n");

  return { subject, body, engine: "local-composer" };
}
