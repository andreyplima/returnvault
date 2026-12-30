export type ItemStatus = "ACTIVE" | "RETURNED" | "KEPT" | "CLAIMED";

export type ReceiptSourceType = "photo" | "email";

export type FilterTab = "all" | "returnable" | "urgent" | "warranty" | "closed";

export type ClaimType = "return" | "warranty" | "exception";

export interface TrackedItem {
  id: string;
  storeName: string;
  orderNumber: string;
  itemName: string;
  category: string;
  price: number;
  quantity: number;
  purchaseDate: string; // YYYY-MM-DD
  returnWindowDays: number;
  returnDeadline: string; // YYYY-MM-DD
  warrantyMonths: number;
  warrantyEndDate: string | null; // YYYY-MM-DD or null when 0 months
  status: ItemStatus;
  sourceType: ReceiptSourceType;
  receiptImageUrl: string | null;
  receiptImagePath?: string;
  receiptFileName: string | null;
  notes: string;
  createdAt: string;
}

export interface ExtractedLineItem {
  itemName: string;
  category: string;
  price: number;
  quantity: number;
  suggestedWarrantyMonths: number;
  warrantyReason: string;
}

export interface ExtractedReceipt {
  storeName: string;
  orderNumber: string;
  purchaseDate: string;
  suggestedReturnDays: number;
  returnPolicyReason: string;
  extractionEngine: "bedrock" | "local-parser";
  confidenceNote: string;
  items: ExtractedLineItem[];
}

export interface ReminderPreference {
  email: string;
  emailEnabled: boolean;
  inAppEnabled: boolean;
  leadDays: number[]; // e.g. [7, 3, 1]
  warrantyNoticeDays: number; // e.g. 30
  dismissedIds: string[];
}

export interface ReminderLogEntry {
  id: string;
  itemId: string;
  itemName: string;
  storeName: string;
  channel: "EMAIL_SES" | "IN_APP";
  recipient: string;
  subject: string;
  bodyPreview: string;
  sentAt: string;
  status: "SENT" | "PREVIEW";
}

export interface UpcomingReminder {
  id: string;
  item: TrackedItem;
  kind: "return" | "warranty";
  daysLeft: number;
  deadlineDate: string;
  urgency: "critical" | "urgent" | "info";
  summary: string;
}

export interface ClaimLetterResult {
  subject: string;
  body: string;
  engine: "bedrock" | "local-composer";
}

export interface DashboardMetrics {
  totalReturnableAmount: number;
  returnableCount: number;
  closingSoonCount: number;
  closingSoonAmount: number;
  activeWarrantyCount: number;
  activeWarrantyValue: number;
  vaultedReceiptsCount: number;
}
