"use client";

import { useRef, useState } from "react";
import { ScanLine } from "lucide-react";
import { scanProductLabel } from "@/lib/registration-client";
import {
  LABEL_FIELDS,
  parseLabelData,
  type LabelResult,
  type LabelValues,
} from "@/lib/registration-packet";

export function UsageNote({ data }: { data?: { model?: string; usage?: LabelResult["usage"] } | null }) {
  if (!data?.usage) return null;
  const u = data.usage;
  return (
    <span className="block text-[12px] text-[#5E6B73]" data-testid="ai-usage">
      {data.model}: {u.inputTokens.toLocaleString()} input / {u.outputTokens.toLocaleString()} output tokens
      {u.estimatedCostUsd != null ? " · about $" + u.estimatedCostUsd.toFixed(4) : ""}
    </span>
  );
}

export function ProductLabelScan({
  current,
  onApply,
  applyLabel = "Save reviewed label",
}: {
  current?: string | null;
  onApply: (values: LabelValues) => Promise<boolean | void> | boolean | void;
  applyLabel?: string;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<(LabelResult & { fallbackReason?: string }) | null>(null);
  const [draft, setDraft] = useState<LabelValues>(parseLabelData(null));

  const run = async (file: File, local: boolean) => {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const r = await scanProductLabel(file, setProgress, local);
      const values = parseLabelData(null);
      for (const [key] of LABEL_FIELDS) values[key] = r.fields[key]?.value ?? "";
      setDraft(values);
      setResult(r);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the product label.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  const apply = async () => {
    setBusy(true);
    setError("");
    try {
      const merged = parseLabelData(current);
      for (const [key] of LABEL_FIELDS) {
        if (draft[key].trim()) merged[key] = draft[key].trim();
      }
      const ok = await onApply(merged);
      if (ok === false) setError("Could not save the label. Try again.");
      else setResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the label.");
    } finally {
      setBusy(false);
    }
  };

  const saved = parseLabelData(current);
  return (
    <div className="space-y-2" aria-label="Product label scanner">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => camera.current?.click()}
          className="inline-flex h-9 items-center gap-1.5 rounded border border-[#0F766E] bg-white px-3 text-[13px] font-medium text-[#0F766E] disabled:opacity-50"
        >
          <ScanLine className="h-4 w-4" />
          Scan product label
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => upload.current?.click()}
          className="text-[13px] text-[#47545C] underline disabled:opacity-50"
        >
          Choose a label photo
        </button>
      </div>
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Product label camera"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void run(f, false);
        }}
      />
      <input
        ref={upload}
        type="file"
        accept="image/*"
        aria-label="Product label photo"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void run(f, false);
        }}
      />
      {!result && current && (saved.modelNumber || saved.brand || saved.manufactureDate) && (
        <p className="text-[12px] text-[#5E6B73]">
          {[
            saved.brand,
            saved.modelNumber ? "Model " + saved.modelNumber : "",
            saved.manufactureDate ? "Manufactured " + saved.manufactureDate : "",
          ].filter(Boolean).join(" · ")}
        </p>
      )}
      {progress && <p role="status" className="text-[13px] text-[#47545C]">{progress}</p>}
      {error && <p role="alert" className="text-[13px] text-[#BE123C]">{error}</p>}
      {result && (
        <div className="space-y-2 rounded border border-[#E2E5E0] bg-white p-3">
          <p className="text-[13px] font-semibold text-[#12191C]">Review product label</p>
          <p className="text-[12px] text-[#5E6B73]">
            {result.fallbackReason || ""}
            {result.engine === "browser-ocr" ? "Read on this device. " : "Read by AI. "}
            Check each value against the label. Fields that could not be read are empty and will not replace saved values.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {LABEL_FIELDS.map(([key, label]) => {
              const c = result.fields[key];
              return (
                <label key={key} className="block text-[12px] text-[#5E6B73]">
                  {label}
                  <span className="ml-1">
                    {c?.value ? "(" + Math.round(c.confidence * 100) + "% confidence)" : "(not found)"}
                  </span>
                  <input
                    type="text"
                    aria-label={"Label " + label.toLowerCase()}
                    value={draft[key]}
                    onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                    placeholder="Not found"
                    className={
                      "mt-1 h-9 w-full rounded border px-2 text-[14px] text-[#12191C] " +
                      (c?.value && c.confidence < 0.7 ? "border-amber-500 bg-amber-50" : "border-[#E2E5E0] bg-white")
                    }
                  />
                </label>
              );
            })}
          </div>
          <UsageNote data={result} />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void apply()}
              className="h-9 rounded bg-[#0F766E] px-3 text-[13px] font-medium text-white disabled:opacity-50"
            >
              {applyLabel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setResult(null)}
              className="h-9 rounded border border-[#E2E5E0] px-3 text-[13px] text-[#47545C]"
            >
              Discard
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
