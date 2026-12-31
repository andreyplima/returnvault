"use client";

import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Loader2,
  Mail,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { addDays, addMonths, formatCurrency, formatShortDate, todayIso } from "@/lib/dates";
import {
  SAMPLE_ORDER_EMAIL,
  SAMPLE_RECEIPT_PHOTO_NAME,
  SAMPLE_RECEIPT_PHOTO_PATH,
} from "@/lib/sample-data";
import { suggestRegistrationForNewItem } from "@/lib/registration";
import { ProductLabelScan } from "./ProductLabelScan";
import { parseLabelData } from "@/lib/registration-packet";
import type {
  ExtractedLineItem,
  ExtractedReceipt,
  ReceiptSourceType,
  TrackedItem,
} from "@/lib/types";

interface EditableDraftItem {
  key: string;
  itemName: string;
  category: string;
  price: string;
  quantity: string;
  warrantyMonths: string;
  warrantyReason: string;
  serialNumber: string;
  registrationNeeded?: ExtractedLineItem["registrationNeeded"];
  registrationUrl?: string | null;
  modelNumber?: string | null;
  labelData?: string | null;
  lowConfidence?: boolean;
}

type ReviewField = NonNullable<ExtractedReceipt["lowConfidenceFields"]>[number];
const LOW_CLASS = " !border-amber-500 !bg-amber-50 ring-1 ring-amber-300";
const CLOUD_TIMEOUT_MS = 29_000;

function cloudAttempt<T>(task: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Cloud extraction timed out.")), CLOUD_TIMEOUT_MS);
    task.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function usableCloudResult(data: ExtractedReceipt): boolean {
  return Boolean(
    data &&
      Array.isArray(data.items) &&
      data.items.length > 0 &&
      (data.storeName || data.items.some((i) => i.itemName))
  );
}

interface AddReceiptDrawerProps {
  open: boolean;
  editingItem: TrackedItem | null;
  onClose: () => void;
  onSaveItems: (items: TrackedItem[], isEdit: boolean) => Promise<boolean> | boolean;
}

const CATEGORIES = [
  "Electronics",
  "Audio",
  "Home",
  "Tools",
  "Apparel",
  "Outdoor",
  "General",
];

function makeKey(): string {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function AddReceiptDrawer({
  open,
  editingItem,
  onClose,
  onSaveItems,
}: AddReceiptDrawerProps) {
  const [sourceMode, setSourceMode] = useState<ReceiptSourceType>("photo");
  const [emailText, setEmailText] = useState("");
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [receiptFileName, setReceiptFileName] = useState<string | null>(null);

  const [extracting, setExtracting] = useState(false);
  const [extractionNote, setExtractionNote] = useState<string>("");
  const [policyReason, setPolicyReason] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");

  // Editable extracted fields
  const [storeName, setStoreName] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(todayIso());
  const [returnWindowDays, setReturnWindowDays] = useState("30");
  const [notes, setNotes] = useState("");
  const [draftItems, setDraftItems] = useState<EditableDraftItem[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const [progress, setProgress] = useState<{ label: string; percent: number | null } | null>(null);
  const [review, setReview] = useState<{
    low: ReviewField[];
    total: number | null;
    subtotal: number | null;
    tax: number | null;
    confirmed: boolean;
  } | null>(null);

  const isLow = (field: ReviewField) =>
    Boolean(review && !review.confirmed && review.low.includes(field));

  useEffect(() => {
    requestRef.current += 1;
    setExtracting(false);
    setProgress(null);
    setReview(null);
    if (!open) return;
    setErrorMessage("");

    if (editingItem) {
      setSourceMode(editingItem.sourceType);
      setReceiptPreviewUrl(editingItem.receiptImageUrl);
      setReceiptFileName(editingItem.receiptFileName);
      setStoreName(editingItem.storeName);
      setOrderNumber(editingItem.orderNumber);
      setPurchaseDate(editingItem.purchaseDate);
      setReturnWindowDays(String(editingItem.returnWindowDays));
      setNotes(editingItem.notes);
      setExtractionNote("Editing saved purchase record.");
      setPolicyReason("");
      setDraftItems([
        {
          key: editingItem.id,
          itemName: editingItem.itemName,
          category: editingItem.category,
          price: String(editingItem.price),
          quantity: String(editingItem.quantity),
          warrantyMonths: String(editingItem.warrantyMonths),
          warrantyReason: "",
          serialNumber: editingItem.serialNumber ?? "",
          labelData: editingItem.labelData ?? null,
          modelNumber: parseLabelData(editingItem.labelData).modelNumber || null,
        },
      ]);
    } else {
      setSourceMode("photo");
      setEmailText("");
      setReceiptPreviewUrl(null);
      setReceiptFileName(null);
      setStoreName("");
      setOrderNumber("");
      setPurchaseDate(todayIso());
      setReturnWindowDays("30");
      setNotes("");
      setExtractionNote("");
      setPolicyReason("");
      setDraftItems([]);
    }
  }, [open, editingItem]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const applyExtraction = (data: ExtractedReceipt) => {
    setStoreName(data.storeName);
    setOrderNumber(data.orderNumber);
    const needsReview =
      data.extractionEngine === "browser-ocr" ||
      data.extractionEngine === "openai" ||
      data.extractionEngine === "bedrock";
    setStoreName(data.storeName || "");
    setOrderNumber(data.orderNumber || "");
    setPurchaseDate(data.purchaseDate || (needsReview ? "" : todayIso()));
    setReview(
      needsReview
        ? {
            low: data.lowConfidenceFields ?? [],
            total: data.total ?? null,
            subtotal: data.subtotal ?? null,
            tax: data.tax ?? null,
            confirmed: false,
          }
        : null
    );
    setReturnWindowDays(String(data.suggestedReturnDays || 30));
    setPolicyReason(data.returnPolicyReason || "");
    setExtractionNote(data.confidenceNote || "");
    setDraftItems(
      data.items.map((item) => ({
        key: makeKey(),
        itemName: item.itemName ?? "",
        category: CATEGORIES.includes(item.category) ? item.category : "General",
        price: item.price > 0 ? String(item.price) : "",
        quantity: String(item.quantity || 1),
        warrantyMonths: String(item.suggestedWarrantyMonths ?? 12),
        warrantyReason: item.warrantyReason || "",
          serialNumber: item.serialNumber ?? "",
          labelData: item.modelNumber
            ? JSON.stringify({ modelNumber: item.modelNumber })
            : null,
        registrationNeeded: item.registrationNeeded,
        registrationUrl: item.registrationUrl ?? null,
        modelNumber: item.modelNumber ?? null,
        lowConfidence: item.lowConfidence,
      }))
    );
  };

  const applyLocalReview = (data: ExtractedReceipt, usedCloud: boolean, email = false) => {
    const note = email
      ? "Read from your order email on this device."
      : "Read from your photo on this device.";
    applyExtraction({
      ...data,
      extractionEngine: "browser-ocr",
      confidenceNote:
        (usedCloud ? "Cloud extraction is unavailable right now. " : "") +
        note +
        " Compare the details with your receipt and correct anything that is wrong. Missing values were left empty.",
      items:
        data.items.length > 0
          ? data.items
          : [
              {
                itemName: "",
                category: "General",
                price: 0,
                quantity: 1,
                suggestedWarrantyMonths: 12,
                warrantyReason: "Default 1-year warranty estimate (editable).",
                lowConfidence: true,
              },
            ],
    });
  };

  const runPhotoExtraction = async (
    previewUrl: string,
    fileName: string,
    mimeType: string,
    isSampleDemo = false,
    file?: File
  ) => {
    const seq = ++requestRef.current;
    setExtracting(true);
    setErrorMessage("");
    setReview(null);
    setExtractionNote("");
    setProgress(null);
    setReceiptPreviewUrl(previewUrl);
    setReceiptFileName(fileName);
    const amplify = process.env.NEXT_PUBLIC_BACKEND_MODE === "amplify";
    try {
      if (isSampleDemo) {
        let json: ExtractedReceipt | null = null;
        if (!amplify) {
          const res = await fetch("/api/extract", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sourceType: "photo", fileName, isSampleDemo }),
          }).catch(() => null);
          if (res && res.ok) json = (await res.json()) as ExtractedReceipt;
        }
        if (!json) {
          const { parseReceiptPhotoLocally, withRegistrationSuggestions } = await import("@/lib/extractor");
          json = withRegistrationSuggestions(parseReceiptPhotoLocally(fileName, true));
        }
        if (seq === requestRef.current) applyExtraction(json);
        return;
      }

      if (amplify) {
        setProgress({ label: "Trying cloud extraction...", percent: null });
        try {
          const json = await cloudAttempt(
            import("@/lib/data-adapter").then(({ invokeAmplifyExtract }) =>
              invokeAmplifyExtract({
                sourceType: "photo",
                fileName,
                imageMimeType: mimeType,
                imageBase64: previewUrl.startsWith("data:") ? previewUrl : undefined,
              })
            )
          );
          if (!usableCloudResult(json)) throw new Error("Cloud extraction returned no items.");
          if (seq === requestRef.current) applyExtraction(json);
          return;
        } catch {
          // Continue with on-device OCR below.
        }
      }
      if (seq !== requestRef.current) return;

      let source: Blob | undefined = file;
      if (!source) source = await (await fetch(previewUrl)).blob();
      const { extractReceiptInBrowser } = await import("@/lib/browser-ocr");
      if (seq !== requestRef.current) return;
      setProgress({ label: "Preparing photo...", percent: 3 });
      const json = await extractReceiptInBrowser(source, (p) => {
        if (seq === requestRef.current) setProgress(p);
      });
      if (seq === requestRef.current) applyLocalReview(json, amplify);
    } catch (err) {
      if (seq !== requestRef.current) return;
      setErrorMessage(
        (err instanceof Error && err.message ? err.message + " " : "") +
          "Your photo is still attached. You can enter the purchase details manually."
      );
    } finally {
      if (seq === requestRef.current) {
        setExtracting(false);
        setProgress(null);
      }
    }
  };

  const handleFileSelected = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    const seq = ++requestRef.current;
    setExtracting(true);
    reader.onload = () => {
      if (seq !== requestRef.current) return;
      const result = typeof reader.result === "string" ? reader.result : "";
      if (result) {
        void runPhotoExtraction(result, file.name, file.type || "image/jpeg", false, file);
      } else {
        setExtracting(false);
        setErrorMessage("Could not open this photo.");
      }
    };
    reader.onerror = () => {
      if (seq !== requestRef.current) return;
      setExtracting(false);
      setErrorMessage("Could not open this photo. Try another image.");
    };
    reader.readAsDataURL(file);
  };

  const handleSamplePhoto = () => {
    void runPhotoExtraction(
      SAMPLE_RECEIPT_PHOTO_PATH,
      SAMPLE_RECEIPT_PHOTO_NAME,
      "image/svg+xml",
      true
    );
  };

  const handleEmailExtract = async (rawOverride?: string) => {
    const text = (rawOverride ?? emailText).trim();
    if (!text) {
      setErrorMessage("Paste an order confirmation email before extracting.");
      return;
    }
    const seq = ++requestRef.current;
    setExtracting(true);
    setErrorMessage("");
    const amplify = process.env.NEXT_PUBLIC_BACKEND_MODE === "amplify";
    try {
      if (amplify) {
        setProgress({ label: "Trying cloud extraction...", percent: null });
        try {
          const json = await cloudAttempt(
            import("@/lib/data-adapter").then(({ invokeAmplifyExtract }) =>
              invokeAmplifyExtract({ sourceType: "email", emailText: text })
            )
          );
          if (!usableCloudResult(json)) throw new Error("Cloud extraction returned no items.");
          if (seq === requestRef.current) applyExtraction(json);
          return;
        } catch {
          // Fall back to the on-device parser.
        }
      }
      const { parseReceiptText } = await import("@/lib/receipt-ocr-parser");
      let json = parseReceiptText(text);
      if (json.items.length === 0) {
        const { parseOrderEmailLocally, withRegistrationSuggestions } = await import("@/lib/extractor");
        const previous = parseOrderEmailLocally(text);
        if (previous.items.some((i) => i.itemName && i.price > 0)) {
          json = withRegistrationSuggestions({
            ...previous,
            purchaseDate: json.purchaseDate,
            orderNumber: json.orderNumber,
            storeName: json.storeName || previous.storeName,
            extractionEngine: "browser-ocr",
            total: json.total,
            subtotal: json.subtotal,
            tax: json.tax,
            lowConfidenceFields: json.lowConfidenceFields,
            items: previous.items.map((i) => ({ ...i, lowConfidence: true })),
          });
        }
      }
      if (seq === requestRef.current) applyLocalReview(json, amplify, true);
    } catch (err) {
      if (seq === requestRef.current) {
        setErrorMessage(
          err instanceof Error ? err.message : "Could not parse order email."
        );
      }
    } finally {
      if (seq === requestRef.current) {
        setExtracting(false);
        setProgress(null);
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!storeName.trim()) {
      setErrorMessage("Enter a store name before saving.");
      return;
    }
    if (!purchaseDate) {
      setErrorMessage("Enter the purchase date before saving.");
      return;
    }

    const parsedWindow = Math.max(0, Number.parseInt(returnWindowDays, 10) || 0);
    const validRows = draftItems.filter((row) => row.itemName.trim().length > 0);
    if (validRows.length === 0) {
      setErrorMessage("Add at least one item with a name.");
      return;
    }

    const deadline = addDays(purchaseDate, parsedWindow);
    const nowIso = new Date().toISOString();

    const saved: TrackedItem[] = validRows.map((row) => {
      const parsedPrice = Math.max(0, Number.parseFloat(row.price) || 0);
      const parsedQty = Math.max(1, Number.parseInt(row.quantity, 10) || 1);
      const parsedWarranty = Math.max(
        0,
        Number.parseInt(row.warrantyMonths, 10) || 0
      );

      const suggestion = suggestRegistrationForNewItem(
        row.itemName.trim(),
        storeName.trim()
      );
      const registration =
        editingItem && validRows.length === 1
          ? {
              serialNumber: row.serialNumber.trim() || null,
              registrationNeeded: editingItem.registrationNeeded ?? null,
              registrationDeadline: editingItem.registrationDeadline ?? null,
              registrationUrl:
                editingItem.registrationUrl ?? suggestion.registrationUrl,
              registrationStatus: editingItem.registrationStatus ?? null,
              registeredOn: editingItem.registeredOn ?? null,
            }
          : {
              serialNumber: row.serialNumber.trim() || null,
              registrationNeeded:
                row.registrationNeeded ?? suggestion.registrationNeeded,
              registrationDeadline: null,
              registrationUrl:
                row.registrationUrl ?? suggestion.registrationUrl,
              registrationStatus: "not_started" as const,
              registeredOn: null,
            };

      return {
        ...registration,
        labelData: row.labelData ?? null,
        id: editingItem ? editingItem.id : `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        storeName: storeName.trim(),
        orderNumber: orderNumber.trim(),
        itemName: row.itemName.trim(),
        category: row.category,
        price: parsedPrice,
        quantity: parsedQty,
        purchaseDate,
        returnWindowDays: parsedWindow,
        returnDeadline: deadline,
        warrantyMonths: parsedWarranty,
        warrantyEndDate: addMonths(purchaseDate, parsedWarranty),
        status: editingItem ? editingItem.status : "ACTIVE",
        sourceType: sourceMode,
        receiptImageUrl: receiptPreviewUrl,
        receiptImagePath:
          editingItem && receiptPreviewUrl === editingItem.receiptImageUrl
            ? editingItem.receiptImagePath
            : undefined,
        receiptFileName: receiptFileName,
        notes: [
          notes.trim(),
          row.modelNumber &&
          row.modelNumber !== row.serialNumber.trim() &&
          !notes.includes(row.modelNumber)
            ? "Model: " + row.modelNumber
            : "",
        ]
          .filter(Boolean)
          .join(" · "),
        createdAt: editingItem ? editingItem.createdAt : nowIso,
      };
    });

    const ok = await onSaveItems(saved, Boolean(editingItem));
    if (ok) {
      onClose();
    } else {
      setErrorMessage(
        "Could not save purchase (storage full or cloud error). Your draft is still here."
      );
    }
  };

  const computedDeadline = addDays(
    purchaseDate,
    Math.max(0, Number.parseInt(returnWindowDays, 10) || 0)
  );

  return (
    <div
      className="drawer-backdrop fixed inset-0 z-50 flex justify-end bg-[#12191C]/40"
      data-open={open}
      aria-hidden={!open}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingItem ? "Edit tracked item" : "Add receipt"}
        data-open={open}
        className="drawer-panel flex h-full w-full max-w-xl flex-col border-l border-[#E2E5E0] bg-white"
      >
        <div className="flex items-center justify-between border-b border-[#E2E5E0] px-6 py-4">
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#12191C]">
              {editingItem ? "Edit purchase" : "Add receipt or order"}
            </h2>
            <p className="mt-0.5 text-[13px] text-[#5E6B73]">
              {editingItem
                ? "Update return window, warranty length, or receipt details."
                : "Upload a receipt photo or paste an order email. Every field stays editable."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="btn-interactive btn-ghost-hover flex h-9 w-9 items-center justify-center rounded text-[#5E6B73]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {!editingItem && (
              <div className="space-y-4">
                <div
                  role="tablist"
                  aria-label="Receipt input method"
                  className="grid grid-cols-2 rounded bg-[#ECEEEB] p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === "photo"}
                    onClick={() => setSourceMode("photo")}
                    className={`btn-interactive inline-flex items-center justify-center gap-2 rounded px-3 py-2 text-[14px] font-medium ${
                      sourceMode === "photo"
                        ? "bg-white text-[#12191C] ring-1 ring-[#E2E5E0]"
                        : "text-[#5E6B73]"
                    }`}
                  >
                    <Camera className="h-4 w-4" />
                    Receipt photo
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === "email"}
                    onClick={() => setSourceMode("email")}
                    className={`btn-interactive inline-flex items-center justify-center gap-2 rounded px-3 py-2 text-[14px] font-medium ${
                      sourceMode === "email"
                        ? "bg-white text-[#12191C] ring-1 ring-[#E2E5E0]"
                        : "text-[#5E6B73]"
                    }`}
                  >
                    <Mail className="h-4 w-4" />
                    Order email
                  </button>
                </div>

                {sourceMode === "photo" ? (
                  <div className="rounded-lg border border-dashed border-[#C7CDC5] bg-[#F5F6F4] p-5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={(e) => {
                        handleFileSelected(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                    <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                      {receiptPreviewUrl ? (
                        <img
                          src={receiptPreviewUrl}
                          alt="Uploaded receipt preview"
                          width={72}
                          height={96}
                          className="h-24 w-[72px] shrink-0 rounded border border-[#E2E5E0] bg-white object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-[#E2E5E0] bg-white text-[#0F766E]">
                          <Upload className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-medium text-[#12191C]">
                          {receiptFileName
                            ? receiptFileName
                            : "Snap or upload a receipt photo"}
                        </p>
                        <p className="mt-0.5 text-[13px] text-[#5E6B73]">
                          Stored with your purchase. We read the store, date, and items from the photo when possible.
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={extracting}
                            className="btn-interactive btn-secondary-hover rounded border border-[#C7CDC5] bg-white px-3 py-1.5 text-[13px] font-medium text-[#12191C]"
                          >
                            Choose photo
                          </button>
                          <button
                            type="button"
                            onClick={handleSamplePhoto}
                            disabled={extracting}
                            className="btn-interactive btn-ghost-hover inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-[13px] font-medium text-[#0F766E]"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Try sample Target receipt
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label
                      htmlFor="order-email-input"
                      className="block text-[13px] font-medium text-[#47545C]"
                    >
                      Paste order confirmation email
                    </label>
                    <textarea
                      id="order-email-input"
                      rows={5}
                      value={emailText}
                      onChange={(e) => setEmailText(e.target.value)}
                      placeholder="Paste receipt text or order email with store, date, order number, and item prices..."
                      className="w-full rounded border border-[#E2E5E0] bg-white px-3.5 py-2.5 text-[14px] text-[#12191C] placeholder:text-[#5E6B73] focus:border-[#0F766E] focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEmailText(SAMPLE_ORDER_EMAIL);
                          void handleEmailExtract(SAMPLE_ORDER_EMAIL);
                        }}
                        disabled={extracting}
                        className="btn-interactive btn-ghost-hover inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[13px] font-medium text-[#0F766E]"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Paste sample Amazon email
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleEmailExtract()}
                        disabled={extracting}
                        className="btn-interactive btn-secondary-hover inline-flex items-center gap-2 rounded border border-[#C7CDC5] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#12191C]"
                      >
                        {extracting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Extract details
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Extraction status banner */}
            {review && !extracting && (
              <div
                role="region"
                aria-label="Check these details"
                data-testid="receipt-review"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-3 text-[14px] text-[#3F3214]"
              >
                <p className="text-[16px] font-semibold">
                  {review.confirmed ? "Details checked" : "Check these details"}
                </p>
                <p className="mt-1 text-[13px]">
                  {review.confirmed
                    ? "You can save this purchase to your vault."
                    : "Automatic scanning can misread a receipt. Fields highlighted in yellow were missing or uncertain."}
                </p>
                <div
                  className={
                    "mt-2 flex flex-wrap gap-x-4 gap-y-1 rounded px-2 py-1.5 text-[13px] " +
                    (isLow("total") ? "bg-white ring-1 ring-amber-400" : "")
                  }
                >
                  {review.subtotal !== null && <span>Subtotal: {formatCurrency(review.subtotal)}</span>}
                  {review.tax !== null && <span>Tax: {formatCurrency(review.tax)}</span>}
                  <span className="font-semibold" data-testid="receipt-total">
                    Receipt total:{" "}
                    {review.total !== null ? formatCurrency(review.total) : "Not found"}
                  </span>
                </div>
                {isLow("items") && (
                  <p className="mt-1 text-[13px]">
                    The items or their sum may not match the receipt. Check each item, quantity, and price.
                  </p>
                )}
                {!review.confirmed && (
                  <button
                    type="button"
                    onClick={() => setReview((r) => (r ? { ...r, confirmed: true } : r))}
                    className="mt-2 rounded border border-amber-500 bg-white px-3 py-1.5 text-[13px] font-medium text-[#3F3214]"
                  >
                    Details are correct
                  </button>
                )}
              </div>
            )}
            {(extracting || extractionNote) && (
              <div className="rounded border border-[#E2E5E0] bg-[#F5F6F4] px-3.5 py-2.5 text-[13px] text-[#47545C]">
                {extracting ? (
                  <div role="status" aria-live="polite">
                    <span className="inline-flex items-center gap-2 font-medium text-[#12191C]">
                      {progress?.label ?? "Extracting store, items, return window, and warranty..."}
                      {progress && progress.percent !== null ? " " + progress.percent + "%" : ""}
                    </span>
                    {progress && progress.percent !== null && (
                      <div
                        role="progressbar"
                        aria-label="Receipt scanning progress"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={progress.percent}
                        className="mt-2 h-1.5 overflow-hidden rounded bg-[#E2E5E0]"
                      >
                        <div
                          className="h-full bg-[#0F766E] transition-all"
                          style={{ width: progress.percent + "%" }}
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <p className="font-medium text-[#12191C]">{extractionNote}</p>
                    {policyReason && (
                      <p className="mt-0.5 text-[#5E6B73]">{policyReason}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Manual start link when user hasn't extracted yet */}
            {!editingItem && draftItems.length === 0 && !extracting && (
              <div className="border-t border-[#E2E5E0] pt-4">
                <button
                  type="button"
                  onClick={() =>
                    setDraftItems([
                      {
                        key: makeKey(),
                        itemName: "",
                        category: "General",
                        price: "",
                        quantity: "1",
                        warrantyMonths: "12",
                        serialNumber: "",
                        warrantyReason: "",
                      },
                    ])
                  }
                  className="btn-interactive btn-ghost-hover inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[13px] font-medium text-[#47545C]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Or enter purchase manually
                </button>
              </div>
            )}

            {/* Editable extracted receipt & line items */}
            {draftItems.length > 0 && (
              <div className="space-y-5 border-t border-[#E2E5E0] pt-5">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="store-name"
                      className="mb-1 block text-[13px] font-medium text-[#47545C]"
                    >
                      Store name
                    </label>
                    <input
                      id="store-name"
                      type="text"
                      required
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder="e.g. Best Buy, Target, Amazon"
                      data-low-confidence={isLow('storeName') || undefined}
                      className={'w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none' + (isLow('storeName') ? LOW_CLASS : '')}
                    />
{isLow('storeName') && <p className='mt-1 text-[12px] font-medium text-amber-800'>Check the store name.</p>}
                  </div>
                  <div>
                    <label
                      htmlFor="order-number"
                      className="mb-1 block text-[13px] font-medium text-[#47545C]"
                    >
                      Order or receipt #
                    </label>
                    <input
                      id="order-number"
                      type="text"
                      value={orderNumber}
                      onChange={(e) => setOrderNumber(e.target.value)}
                      placeholder="Optional"
                      data-low-confidence={isLow('orderNumber') || undefined}
                      className={'w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] tabular focus:border-[#0F766E] focus:outline-none' + (isLow('orderNumber') ? LOW_CLASS : '')}
                    />
{isLow('orderNumber') && <p className='mt-1 text-[12px] font-medium text-amber-800'>Check the order or receipt number; leave empty if there is none.</p>}
                  </div>
                  <div>
                    <label
                      htmlFor="purchase-date"
                      className="mb-1 block text-[13px] font-medium text-[#47545C]"
                    >
                      Purchase date
                    </label>
                    <input
                      id="purchase-date"
                      type="date"
                      required
                      value={purchaseDate}
                      onChange={(e) => setPurchaseDate(e.target.value)}
                      data-low-confidence={isLow('purchaseDate') || undefined}
                      className={'w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] tabular focus:border-[#0F766E] focus:outline-none' + (isLow('purchaseDate') ? LOW_CLASS : '')}
                    />
{isLow('purchaseDate') && <p className='mt-1 text-[12px] font-medium text-amber-800'>Check the purchase date.</p>}
                  </div>
                  <div>
                    <label
                      htmlFor="return-days"
                      className="mb-1 block text-[13px] font-medium text-[#47545C]"
                    >
                      Return window (days)
                    </label>
                    <input
                      id="return-days"
                      type="number"
                      min={0}
                      max={730}
                      value={returnWindowDays}
                      onChange={(e) => setReturnWindowDays(e.target.value)}
                      className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] tabular focus:border-[#0F766E] focus:outline-none"
                    />
                    <p className="mt-1 text-[13px] text-[#0F766E] tabular">
                      {purchaseDate ? "Deadline: " + formatShortDate(computedDeadline) : "Enter a purchase date to calculate the deadline"}
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[14px] font-semibold text-[#12191C]">
                      Items ({draftItems.length})
                    </h3>
                    {!editingItem && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftItems((prev) => [
                            ...prev,
                            {
                              key: makeKey(),
                              itemName: "",
                              category: "General",
                              price: "",
                              quantity: "1",
                              warrantyMonths: "12",
                        serialNumber: "",
                              warrantyReason: "",
                            },
                          ])
                        }
                        className="btn-interactive btn-ghost-hover inline-flex items-center gap-1 rounded px-2 py-1 text-[13px] font-medium text-[#0F766E]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add item
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-[#E2E5E0] rounded border border-[#E2E5E0]">
                    {draftItems.map((row, idx) => {
                      const warrantyEnd = addMonths(
                        purchaseDate,
                        Math.max(0, Number.parseInt(row.warrantyMonths, 10) || 0)
                      );
                      return (
                        <div
                          key={row.key}
                          data-testid="receipt-item"
                          className={
                            "space-y-3 p-3.5 " +
                            (review && !review.confirmed && (row.lowConfidence || isLow("items"))
                              ? "bg-amber-50 ring-1 ring-inset ring-amber-400"
                              : "")
                          }
                        >
                          {review && !review.confirmed && row.lowConfidence && (
                            <p className="text-[12px] font-medium text-amber-800">
                              This item was hard to read. Check its name, price, and quantity.
                            </p>
                          )}
                          <div className="flex items-start gap-2">
                            <div className="flex-1">
                              <label className="mb-1 block text-[13px] font-medium text-[#47545C]">
                                Item name
                              </label>
                              <input
                                type="text"
                                required
                                value={row.itemName}
                                onChange={(e) =>
                                  setDraftItems((prev) =>
                                    prev.map((r, i) =>
                                      i === idx
                                        ? { ...r, itemName: e.target.value }
                                        : r
                                    )
                                  )
                                }
                                placeholder="e.g. Sony WH-1000XM5 Headphones"
                                className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-1.5 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
                              />
                            </div>
                            {draftItems.length > 1 && !editingItem && (
                              <button
                                type="button"
                                aria-label="Remove item"
                                onClick={() =>
                                  setDraftItems((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  )
                                }
                                className="btn-interactive btn-ghost-hover mt-6 flex h-8 w-8 items-center justify-center rounded text-[#5E6B73]"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                            <div>
                              <label className="mb-1 block text-[13px] text-[#5E6B73]">
                                Price ($)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                required
                                value={row.price}
                                onChange={(e) =>
                                  setDraftItems((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, price: e.target.value } : r
                                    )
                                  )
                                }
                                className="w-full rounded border border-[#E2E5E0] bg-white px-2.5 py-1.5 text-[14px] text-[#12191C] tabular focus:border-[#0F766E] focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[13px] text-[#5E6B73]">
                                Qty
                              </label>
                              <input
                                type="number"
                                min="1"
                                max="99"
                                value={row.quantity}
                                onChange={(e) =>
                                  setDraftItems((prev) =>
                                    prev.map((r, i) =>
                                      i === idx
                                        ? { ...r, quantity: e.target.value }
                                        : r
                                    )
                                  )
                                }
                                className="w-full rounded border border-[#E2E5E0] bg-white px-2.5 py-1.5 text-[14px] text-[#12191C] tabular focus:border-[#0F766E] focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[13px] text-[#5E6B73]">
                                Category
                              </label>
                              <select
                                value={row.category}
                                onChange={(e) =>
                                  setDraftItems((prev) =>
                                    prev.map((r, i) =>
                                      i === idx
                                        ? { ...r, category: e.target.value }
                                        : r
                                    )
                                  )
                                }
                                className="w-full rounded border border-[#E2E5E0] bg-white px-2 py-1.5 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
                              >
                                {CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-[13px] text-[#5E6B73]">
                                Warranty (mo)
                              </label>
                              <input
                                type="number"
                                min="0"
                                max="120"
                                value={row.warrantyMonths}
                                onChange={(e) =>
                                  setDraftItems((prev) =>
                                    prev.map((r, i) =>
                                      i === idx
                                        ? { ...r, warrantyMonths: e.target.value }
                                        : r
                                    )
                                  )
                                }
                                className="w-full rounded border border-[#E2E5E0] bg-white px-2.5 py-1.5 text-[14px] text-[#12191C] tabular focus:border-[#0F766E] focus:outline-none"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="mb-1 block text-[13px] text-[#5E6B73]">
                              Model / serial number (optional)
                            </label>
                            <input
                              type="text"
                              value={row.serialNumber}
                              onChange={(e) =>
                                setDraftItems((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, serialNumber: e.target.value }
                                      : r
                                  )
                                )
                              }
                              placeholder="Needed by most brand registration forms"
                              className="w-full rounded border border-[#E2E5E0] bg-white px-2.5 py-1.5 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
                            />
                            <div className="mt-2">
                              <ProductLabelScan
                                current={row.labelData}
                                applyLabel="Use reviewed label"
                                onApply={(values) => {
                                  setDraftItems((prev) =>
                                    prev.map((r) => {
                                      if (r.key !== row.key) return r;
                                      const previous = parseLabelData(r.labelData);
                                      return {
                                        ...r,
                                        labelData: JSON.stringify(values),
                                        modelNumber: values.modelNumber || r.modelNumber || null,
                                        serialNumber:
                                          values.serialNumber &&
                                          (values.serialNumber !== previous.serialNumber || !r.serialNumber)
                                            ? values.serialNumber
                                            : r.serialNumber,
                                      };
                                    })
                                  );
                                }}
                              />
                            </div>
                            {row.modelNumber && row.modelNumber !== row.serialNumber && (
                              <p className="mt-1 text-[12px] text-[#5E6B73]">
                                Model: {row.modelNumber} (saved in notes)
                              </p>
                            )}
                          </div>

                          <p className="text-[13px] text-[#5E6B73] tabular">
                            {!purchaseDate ? "Warranty date depends on the purchase date" : warrantyEnd
                              ? `Warranty ends ${formatShortDate(warrantyEnd)}`
                              : "No warranty tracked"}
                            {row.warrantyReason ? ` · ${row.warrantyReason}` : ""}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="receipt-notes"
                    className="mb-1 block text-[13px] font-medium text-[#47545C]"
                  >
                    Notes (optional)
                  </label>
                  <input
                    id="receipt-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Serial number, packaging status, gift recipient"
                    className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Reserved validation area + sticky footer (zero CLS) */}
          <div className="border-t border-[#E2E5E0] bg-white px-6 py-4">
            <div className="min-h-[20px] text-[13px] font-medium text-[#BE123C]">
              {errorMessage}
            </div>
            <div className="mt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="btn-interactive btn-secondary-hover rounded border border-[#E2E5E0] bg-white px-4 py-2 text-[14px] font-medium text-[#12191C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={draftItems.length === 0 || extracting}
                className="btn-interactive btn-primary-hover rounded bg-[#0F766E] px-4 py-2 text-[14px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-45"
              >
                {editingItem ? "Save changes" : "Save to vault"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
