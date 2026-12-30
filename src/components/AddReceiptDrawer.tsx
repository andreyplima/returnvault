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
import { addDays, addMonths, formatShortDate, todayIso } from "@/lib/dates";
import {
  SAMPLE_ORDER_EMAIL,
  SAMPLE_RECEIPT_PHOTO_NAME,
  SAMPLE_RECEIPT_PHOTO_PATH,
} from "@/lib/sample-data";
import { suggestRegistrationForNewItem } from "@/lib/registration";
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

  useEffect(() => {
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
    setPurchaseDate(data.purchaseDate || todayIso());
    setReturnWindowDays(String(data.suggestedReturnDays || 30));
    setPolicyReason(data.returnPolicyReason || "");
    setExtractionNote(data.confidenceNote || "");
    setDraftItems(
      data.items.map((item) => ({
        key: makeKey(),
        itemName: item.itemName,
        category: CATEGORIES.includes(item.category) ? item.category : "General",
        price: item.price > 0 ? String(item.price) : "",
        quantity: String(item.quantity || 1),
        warrantyMonths: String(item.suggestedWarrantyMonths ?? 12),
        warrantyReason: item.warrantyReason || "",
        serialNumber: item.serialNumber ?? "",
        registrationNeeded: item.registrationNeeded,
        registrationUrl: item.registrationUrl ?? null,
      }))
    );
  };

  const runPhotoExtraction = async (
    previewUrl: string,
    fileName: string,
    mimeType: string,
    isSampleDemo = false
  ) => {
    setExtracting(true);
    setErrorMessage("");
    setReceiptPreviewUrl(previewUrl);
    setReceiptFileName(fileName);
    try {
      let json: ExtractedReceipt;
      if (process.env.NEXT_PUBLIC_BACKEND_MODE === "amplify" && !isSampleDemo) {
        const { invokeAmplifyExtract } = await import("@/lib/data-adapter");
        json = await invokeAmplifyExtract({
          sourceType: "photo",
          fileName,
          imageMimeType: mimeType,
          imageBase64: previewUrl.startsWith("data:") ? previewUrl : undefined,
        });
      } else {
        const res = await fetch("/api/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sourceType: "photo",
            fileName,
            isSampleDemo,
          }),
        });
        const data = (await res.json()) as ExtractedReceipt & { error?: string };
        if (!res.ok) throw new Error(data.error || "Extraction failed.");
        json = data;
      }
      applyExtraction(json);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not extract receipt details."
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleFileSelected = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (result) {
        void runPhotoExtraction(result, file.name, file.type || "image/jpeg");
      }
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
    setExtracting(true);
    setErrorMessage("");
    try {
      let json: ExtractedReceipt;
      if (process.env.NEXT_PUBLIC_BACKEND_MODE === "amplify") {
        const { invokeAmplifyExtract } = await import("@/lib/data-adapter");
        json = await invokeAmplifyExtract({
          sourceType: "email",
          emailText: text,
        });
      } else {
        const res = await fetch("/api/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sourceType: "email",
            emailText: text,
          }),
        });
        const data = (await res.json()) as ExtractedReceipt & { error?: string };
        if (!res.ok) throw new Error(data.error || "Extraction failed.");
        json = data;
      }
      applyExtraction(json);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not parse order email."
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!storeName.trim()) {
      setErrorMessage("Enter a store name before saving.");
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
        notes: notes.trim(),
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
                      onChange={(e) => handleFileSelected(e.target.files?.[0])}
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
                          Stored permanently so thermal ink never fades. AI extracts store, date, items, and policy.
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
            {(extracting || extractionNote) && (
              <div className="rounded border border-[#E2E5E0] bg-[#F5F6F4] px-3.5 py-2.5 text-[13px] text-[#47545C]">
                {extracting ? (
                  <span className="inline-flex items-center gap-2 font-medium text-[#12191C]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F766E]" />
                    Extracting store, items, return window, and warranty...
                  </span>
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
                      className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
                    />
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
                      className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] tabular focus:border-[#0F766E] focus:outline-none"
                    />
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
                      className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] tabular focus:border-[#0F766E] focus:outline-none"
                    />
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
                      Deadline: {formatShortDate(computedDeadline)}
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
                        <div key={row.key} className="space-y-3 p-3.5">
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
                          </div>

                          <p className="text-[13px] text-[#5E6B73] tabular">
                            {warrantyEnd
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
