"use client";

import { useEffect, useState } from "react";
import { Share, X } from "lucide-react";

const DISMISSED_KEY = "returnvault:install-hint-dismissed:v1";

export function InstallHint() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    const isIPhone = /iPhone|iPod/.test(ua);
    const isOtherBrowser =
      /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\/|FBAN|FBAV|Instagram/.test(ua);
    const isSafari = /Safari\//.test(ua) && !isOtherBrowser;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;

    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(DISMISSED_KEY) === "1";
    } catch {
      // Storage unavailable: show the hint for this visit only.
    }
    setVisible(isIPhone && isSafari && !standalone && !dismissed);
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Still dismissed for this visit.
    }
  };

  return (
    <aside
      aria-label="Install ReturnVault"
      className="mt-4 flex items-center gap-3 rounded-lg border border-[#E2E5E0] bg-[#E8F5F3] px-4 py-2.5"
    >
      <Share aria-hidden="true" className="h-4 w-4 shrink-0 text-[#0F766E]" />
      <p className="min-w-0 flex-1 text-[13px] text-[#47545C]">
        <span className="block text-[14px] font-semibold text-[#12191C]">
          Install ReturnVault
        </span>
        Tap Share, then Add to Home Screen.
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss install hint"
        className="btn-interactive btn-ghost-hover flex h-10 w-10 shrink-0 items-center justify-center rounded text-[#47545C]"
      >
        <X className="h-4 w-4" />
      </button>
    </aside>
  );
}
