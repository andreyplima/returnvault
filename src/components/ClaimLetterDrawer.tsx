"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Loader2,
  Mail,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import {
  formatCurrency,
  formatShortDate,
  getReturnCountdown,
  getWarrantyStatus,
} from "@/lib/dates";
import type { ClaimLetterResult, ClaimType, TrackedItem } from "@/lib/types";
import { composeClaimTemplate, getSupportLink } from "@/lib/claim-template";
import { getItemModel } from "@/lib/registration";

interface ClaimLetterDrawerProps {
  item: TrackedItem | null;
  referenceDate: string;
  defaultCustomerName: string;
  isCloud: boolean;
  onClose: () => void;
}

const CLAIM_MODES: { value: ClaimType; label: string }[] = [
  { value: "return", label: "Return request" },
  { value: "warranty", label: "Warranty claim" },
  { value: "exception", label: "Late exception" },
];

function withClaimTimeout<T>(task: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("AI took too long to answer.")), 29_000);
    task.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

export function ClaimLetterDrawer({
  item,
  referenceDate,
  defaultCustomerName,
  isCloud,
  onClose,
}: ClaimLetterDrawerProps) {
  const [claimType, setClaimType] = useState<ClaimType>("return");
  const [issueDescription, setIssueDescription] = useState("");
  const [customerName, setCustomerName] = useState(defaultCustomerName);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [engine, setEngine] = useState<ClaimLetterResult["engine"]>("local-composer");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const reqSeqRef = useRef(0);

  // The free template is instant. AI runs only when the person asks for it.
  const applyTemplate = useCallback(
    (targetItem: TrackedItem, mode: ClaimType, note: string, signer: string) => {
      reqSeqRef.current += 1;
      setLoading(false);
      setErrorMessage("");
      const data = composeClaimTemplate(targetItem, mode, note, signer);
      setSubject(data.subject);
      setBody(data.body);
      setEngine(data.engine);
    },
    []
  );

  const writeWithAi = async (targetItem: TrackedItem) => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setErrorMessage("");
    try {
      const model = getItemModel(targetItem);
      const serial = targetItem.serialNumber?.trim();
      // Send only order details, never receipt photos or private notes.
      const data = await withClaimTimeout(
        import("@/lib/data-adapter").then(({ invokeAmplifyDraftClaim }) =>
          invokeAmplifyDraftClaim({
            claimType,
            itemName: targetItem.itemName,
            storeName: targetItem.storeName,
            orderNumber: targetItem.orderNumber,
            price: targetItem.price,
            quantity: targetItem.quantity,
            purchaseDate: targetItem.purchaseDate,
            returnDeadline: targetItem.returnDeadline,
            warrantyEndDate: targetItem.warrantyEndDate,
            issueDescription,
            customerName,
            serialNumber:
              [model && `model ${model}`, serial && `serial ${serial}`]
                .filter(Boolean)
                .join(", ") || undefined,
            supportUrl: getSupportLink(targetItem)?.url,
          })
        )
      );
      if (!data?.body) throw new Error("AI returned an empty letter.");
      if (seq !== reqSeqRef.current) return;
      setSubject(data.subject);
      setBody(data.body);
      setEngine(data.engine);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setErrorMessage(
        (err instanceof Error ? err.message : "AI could not write the letter.") +
          " Your current letter is unchanged."
      );
    } finally {
      if (seq === reqSeqRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (!item) {
      reqSeqRef.current += 1;
      setSubject("");
      setBody("");
      setErrorMessage("");
      setLoading(false);
      return;
    }
    const countdown = getReturnCountdown(item, referenceDate);
    const warranty = getWarrantyStatus(item, referenceDate);
    const defaultMode: ClaimType = countdown.isOpen
      ? "return"
      : warranty.active
        ? "warranty"
        : "exception";

    setClaimType(defaultMode);
    setIssueDescription("");
    setCustomerName(defaultCustomerName);
    setCopied(false);
    applyTemplate(item, defaultMode, "", defaultCustomerName);
  }, [item, referenceDate, defaultCustomerName, applyTemplate]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  const handleCopy = async () => {
    const fullText = `Subject: ${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMessage("Clipboard access was blocked by the browser.");
    }
  };

  const handleDownload = () => {
    if (!item) return;
    const blob = new Blob([`Subject: ${subject}\n\n${body}\n`], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${item.storeName.toLowerCase().replace(/\s+/g, "-")}-${claimType}-letter.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const isOpen = Boolean(item);
  const mailtoHref = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <div
      className="drawer-backdrop fixed inset-0 z-50 flex justify-end bg-[#12191C]/40"
      data-open={isOpen}
      aria-hidden={!isOpen}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Draft return or warranty claim letter"
        data-open={isOpen}
        className="drawer-panel flex h-full w-full max-w-xl flex-col border-l border-[#E2E5E0] bg-white"
      >
        {item && (
          <>
            <div className="flex items-center justify-between border-b border-[#E2E5E0] px-6 py-4">
              <div className="min-w-0">
                <h2 className="truncate text-[18px] font-semibold tracking-[-0.02em] text-[#12191C]">
                  Draft claim letter
                </h2>
                <p className="mt-0.5 truncate text-[13px] text-[#5E6B73] tabular">
                  {item.itemName} · {item.storeName} ·{" "}
                  {formatCurrency(item.price * Math.max(1, item.quantity))}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close claim letter drawer"
                className="btn-interactive btn-ghost-hover flex h-9 w-9 shrink-0 items-center justify-center rounded text-[#5E6B73]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div>
                <div
                  role="tablist"
                  aria-label="Letter type"
                  className="grid grid-cols-3 rounded bg-[#ECEEEB] p-1"
                >
                  {CLAIM_MODES.map((mode) => (
                    <button
                      key={mode.value}
                      type="button"
                      role="tab"
                      aria-selected={claimType === mode.value}
                      onClick={() => {
                        setClaimType(mode.value);
                        applyTemplate(
                          item,
                          mode.value,
                          issueDescription,
                          customerName
                        );
                      }}
                      className={`btn-interactive rounded px-2.5 py-2 text-[13px] font-medium ${
                        claimType === mode.value
                          ? "bg-white text-[#12191C] ring-1 ring-[#E2E5E0]"
                          : "text-[#5E6B73]"
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="claim-signer"
                    className="mb-1 block text-[13px] font-medium text-[#47545C]"
                  >
                    Your name
                  </label>
                  <input
                    id="claim-signer"
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="claim-note"
                    className="mb-1 block text-[13px] font-medium text-[#47545C]"
                  >
                    Reason or defect detail
                  </label>
                  <input
                    id="claim-note"
                    type="text"
                    value={issueDescription}
                    onChange={(e) => setIssueDescription(e.target.value)}
                    placeholder="e.g. Unopened box, left side has no sound"
                    className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] text-[#12191C] placeholder:text-[#5E6B73] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[#E2E5E0] py-2.5 text-[13px] text-[#5E6B73] tabular">
                <span>
                  Purchased {formatShortDate(item.purchaseDate)} · Return by{" "}
                  {formatShortDate(item.returnDeadline)}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    applyTemplate(
                      item,
                      claimType,
                      issueDescription,
                      customerName
                    )
                  }
                  disabled={loading}
                  className="btn-interactive btn-ghost-hover inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-medium text-[#0F766E]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Update letter
                </button>
                {isCloud && (
                  <button
                    type="button"
                    onClick={() => void writeWithAi(item)}
                    disabled={loading}
                    className="btn-interactive btn-secondary-hover inline-flex items-center gap-1.5 rounded border border-[#0F766E] bg-white px-2.5 py-1 font-medium text-[#0F766E]"
                  >
                    {loading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {loading ? "Writing..." : "Write with AI"}
                  </button>
                )}
                </div>
              </div>

              {engine !== "bedrock" && engine !== "openai" && body && !loading && (
                <div
                  role="note"
                  data-testid="claim-template-notice"
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-3 text-[13px] text-[#3F3214]"
                >
                  <p className="text-[14px] font-semibold">
                    Check this letter before you send it
                  </p>
                  <p className="mt-1">
                    It was filled in from your saved purchase details. Replace any text in brackets.
                    If you change your name or the reason above, select Update letter
                    {isCloud ? ", or have AI write a version for you." : "."}
                  </p>
                  {(() => {
                    const support = getSupportLink(item);
                    return support ? (
                      <a
                        href={support.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-block font-medium text-[#0F766E] underline"
                      >
                        Open {support.brand} support
                      </a>
                    ) : null;
                  })()}
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="claim-subject"
                    className="mb-1 block text-[13px] font-medium text-[#47545C]"
                  >
                    Email subject
                  </label>
                  <input
                    id="claim-subject"
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] font-medium text-[#12191C] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor="claim-body"
                      className="text-[13px] font-medium text-[#47545C]"
                    >
                      Letter body
                    </label>
                    <span className="text-[13px] text-[#5E6B73]">
                      {engine === "openai"
                        ? "Drafted by OpenAI"
                        : engine === "bedrock"
                          ? "Drafted by Amazon Bedrock"
                          : "Editable template"}
                    </span>
                  </div>
                  <textarea
                    id="claim-body"
                    rows={12}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    className="w-full rounded border border-[#E2E5E0] bg-[#FAFBF9] px-3.5 py-3 text-[14px] leading-relaxed text-[#12191C] focus:border-[#0F766E] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-[#E2E5E0] bg-white px-6 py-4">
              <div className="min-h-[20px] text-[13px] font-medium text-[#BE123C]">
                {errorMessage}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <a
                    href={mailtoHref}
                    className="btn-interactive btn-secondary-hover inline-flex items-center gap-1.5 rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] font-medium text-[#12191C]"
                  >
                    <Mail className="h-4 w-4 text-[#5E6B73]" />
                    Open in email
                  </a>
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="btn-interactive btn-secondary-hover inline-flex items-center gap-1.5 rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[14px] font-medium text-[#12191C]"
                  >
                    <Download className="h-4 w-4 text-[#5E6B73]" />
                    Download .txt
                  </button>
                </div>

                {/* Fixed-width swap label so "Copy letter" -> "Copied" causes 0px shift */}
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="btn-interactive btn-primary-hover inline-flex items-center justify-center rounded bg-[#0F766E] px-4 py-2 text-[14px] font-medium text-white"
                >
                  <span className="swap-grid">
                    <span
                      className={`inline-flex items-center gap-1.5 ${
                        copied ? "opacity-0" : "opacity-100"
                      }`}
                    >
                      <Copy className="h-4 w-4" />
                      Copy letter
                    </span>
                    <span
                      aria-live="polite"
                      className={`inline-flex items-center gap-1.5 ${
                        copied ? "opacity-100" : "opacity-0"
                      }`}
                    >
                      <Check className="h-4 w-4" />
                      Copied
                    </span>
                  </span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
