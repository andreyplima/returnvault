"use client";

import { useEffect, useState } from "react";
import { Download, FileText, ShieldCheck, X, ZoomIn, ZoomOut } from "lucide-react";
import {
  formatCurrency,
  formatShortDate,
  getReturnCountdown,
  getWarrantyStatus,
} from "@/lib/dates";
import { type CloudConnectionState } from "@/lib/data-adapter";
import type { TrackedItem } from "@/lib/types";
import { RegistrationCard, type RegistrationPatch } from "./RegistrationCard";

interface ReceiptVaultModalProps {
  item: TrackedItem | null;
  referenceDate: string;
  cloudState?: CloudConnectionState;
  onClose: () => void;
  onOpenClaim: (item: TrackedItem) => void;
  ownerName?: string;
  ownerEmail?: string;
  onUpdateRegistration?: (
    item: TrackedItem,
    patch: RegistrationPatch
  ) => Promise<boolean> | boolean;
}

export function ReceiptVaultModal({
  item,
  referenceDate,
  cloudState = "local",
  onClose,
  onOpenClaim,
  ownerName = "",
  ownerEmail = "",
  onUpdateRegistration,
}: ReceiptVaultModalProps) {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    setZoomed(false);
  }, [item?.id]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  const isOpen = Boolean(item);
  const countdown = item ? getReturnCountdown(item, referenceDate) : null;
  const warranty = item ? getWarrantyStatus(item, referenceDate) : null;

  return (
    <div
      className="drawer-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#12191C]/45 p-4"
      data-open={isOpen}
      aria-hidden={!isOpen}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Receipt vault preview"
        data-open={isOpen}
        className="modal-panel flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[#E2E5E0] bg-white"
      >
        {item && countdown && warranty && (
          <>
            <div className="flex items-center justify-between border-b border-[#E2E5E0] px-5 py-4">
              <div className="min-w-0">
                <h2 className="truncate text-[18px] font-semibold tracking-[-0.02em] text-[#12191C]">
                  {item.itemName}
                </h2>
                <p className="mt-0.5 text-[13px] text-[#5E6B73] tabular">
                  {item.storeName} · Purchased {formatShortDate(item.purchaseDate)}
                  {item.orderNumber ? ` · #${item.orderNumber}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close receipt viewer"
                className="btn-interactive btn-ghost-hover flex h-9 w-9 shrink-0 items-center justify-center rounded text-[#5E6B73]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[1.25fr_1fr]">
              <div className="flex flex-col border-b border-[#E2E5E0] bg-[#ECEEEB] md:border-r md:border-b-0">
                <div className="flex items-center justify-between border-b border-[#E2E5E0] bg-[#F5F6F4] px-4 py-2.5 text-[13px] text-[#47545C]">
                  <span className="truncate font-medium">
                    {item.receiptFileName ?? "Archived receipt copy"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {item.receiptImageUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() => setZoomed((z) => !z)}
                          className="btn-interactive btn-secondary-hover inline-flex items-center gap-1 rounded border border-[#E2E5E0] bg-white px-2.5 py-1 text-[13px] font-medium text-[#12191C]"
                        >
                          {zoomed ? (
                            <>
                              <ZoomOut className="h-3.5 w-3.5" />
                              Fit
                            </>
                          ) : (
                            <>
                              <ZoomIn className="h-3.5 w-3.5" />
                              Zoom
                            </>
                          )}
                        </button>
                        <a
                          href={item.receiptImageUrl}
                          download={item.receiptFileName ?? `${item.id}-receipt`}
                          className="btn-interactive btn-secondary-hover inline-flex items-center gap-1 rounded border border-[#E2E5E0] bg-white px-2.5 py-1 text-[13px] font-medium text-[#12191C]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </a>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-1 items-center justify-center overflow-auto p-5">
                  {item.receiptImageUrl ? (
                    <img
                      src={item.receiptImageUrl}
                      alt={`Archived receipt for ${item.itemName}`}
                      width={420}
                      height={580}
                      className={`rounded border border-[#D8DCD6] bg-white object-contain transition-transform duration-200 ${
                        zoomed ? "w-[460px] max-w-none" : "max-h-[440px] w-auto"
                      }`}
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 py-12 text-center text-[#5E6B73]">
                      <FileText className="h-8 w-8 text-[#8D989F]" />
                      <p className="text-[15px] font-medium text-[#12191C]">
                        Email record archived
                      </p>
                      <p className="max-w-xs text-[13px]">
                        This purchase was extracted from a pasted confirmation email without a photo attachment.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col justify-between p-5">
                <dl className="divide-y divide-[#E2E5E0] text-[15px]">
                  <div className="flex items-baseline justify-between py-3 first:pt-0">
                    <dt className="text-[13px] text-[#5E6B73]">Amount</dt>
                    <dd className="font-semibold text-[#12191C] tabular">
                      {formatCurrency(item.price * Math.max(1, item.quantity))}
                      {item.quantity > 1 ? ` (×${item.quantity})` : ""}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between py-3">
                    <dt className="text-[13px] text-[#5E6B73]">Return deadline</dt>
                    <dd className="text-right tabular">
                      <span className="block font-medium text-[#12191C]">
                        {formatShortDate(item.returnDeadline)}
                      </span>
                      <span
                        className="text-[13px] font-medium"
                        style={{
                          color:
                            countdown.urgency === "critical"
                              ? "var(--status-critical-fg)"
                              : countdown.urgency === "urgent"
                                ? "var(--status-urgent-fg)"
                                : countdown.urgency === "safe"
                                  ? "var(--status-safe-fg)"
                                  : "var(--status-closed-fg)",
                        }}
                      >
                        {countdown.label}
                      </span>
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between py-3">
                    <dt className="text-[13px] text-[#5E6B73]">Warranty ends</dt>
                    <dd className="text-right tabular">
                      <span className="block font-medium text-[#12191C]">
                        {warranty.label}
                      </span>
                      <span className="text-[13px] text-[#5E6B73]">
                        {warranty.detail}
                      </span>
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between py-3">
                    <dt className="text-[13px] text-[#5E6B73]">Vault protection</dt>
                    <dd className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#0F766E]">
                      <ShieldCheck className="h-4 w-4" />
                      {cloudState === "connected" && !item.id.startsWith("demo-")
                        ? "Amazon S3 private vault"
                        : "Stored locally (unfaded)"}
                    </dd>
                  </div>
                  {item.notes && (
                    <div className="py-3">
                      <dt className="text-[13px] text-[#5E6B73]">Notes</dt>
                      <dd className="mt-1 text-[14px] text-[#12191C]">
                        {item.notes}
                      </dd>
                    </div>
                  )}
                </dl>

                {onUpdateRegistration && (
                  <RegistrationCard
                    item={item}
                    referenceDate={referenceDate}
                    ownerName={ownerName}
                    ownerEmail={ownerEmail}
                    onUpdate={onUpdateRegistration}
                  />
                )}

                <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-[#E2E5E0] pt-4">
                  <button
                    type="button"
                    onClick={onClose}
                    className="btn-interactive btn-secondary-hover rounded border border-[#E2E5E0] bg-white px-3.5 py-2 text-[14px] font-medium text-[#12191C]"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenClaim(item);
                    }}
                    className="btn-interactive btn-primary-hover rounded bg-[#0F766E] px-4 py-2 text-[14px] font-medium text-white"
                  >
                    Draft claim letter
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
