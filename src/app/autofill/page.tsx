"use client";

import { useEffect, useRef, useState } from "react";
import { getBookmarklet } from "@/lib/bookmarklet";

export default function AutofillHelpPage() {
  const link = useRef<HTMLAnchorElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // React sanitizes javascript: URLs in rendered props; set this trusted URL directly.
    link.current?.setAttribute("href", getBookmarklet());
  }, []);

  return (
    <main className="mx-auto max-w-2xl px-5 py-8 text-[#12191C]">
      <a href="/" className="text-sm text-[#0F766E] underline">Back to ReturnVault</a>
      <h1 className="mt-4 text-2xl font-semibold">Fill with ReturnVault</h1>
      <p className="mt-2 text-[15px] text-[#47545C]">
        Save this bookmark once, then use it on a brand's registration form to fill in your prepared registration details.
      </p>

      <div className="my-6 rounded-lg border border-dashed border-[#0F766E] bg-[#F4F7F5] p-5 text-center">
        <a
          ref={link}
          draggable
          href="#drag-to-bookmarks"
          onClick={(e) => {
            e.preventDefault();
            alert("Drag this link to your browser's bookmarks bar, then use it on a brand's registration page.");
          }}
          className="inline-flex cursor-grab rounded bg-[#0F766E] px-4 py-2.5 text-[15px] font-medium text-white"
        >
          Fill with ReturnVault
        </a>
        <p className="mt-3 text-[13px] text-[#47545C]">Drag this link to your bookmarks bar.</p>
      </div>

      <h2 className="text-lg font-semibold">Set up on desktop</h2>
      <ol className="mt-2 list-decimal space-y-2 pl-5 text-[14px] text-[#47545C]">
        <li>Show your browser's bookmarks bar. In Chrome or Edge, press Ctrl+Shift+B on Windows or Cmd+Shift+B on a Mac. In Safari, choose View, then Show Favorites Bar.</li>
        <li>Drag the green <strong>Fill with ReturnVault</strong> link above onto the bookmarks bar.</li>
        <li>If dragging doesn't work, create a bookmark manually, name it <strong>Fill with ReturnVault</strong>, and paste the copied bookmark code as its URL.</li>
      </ol>
      <button
        type="button"
        className="mt-3 rounded border border-[#E2E5E0] bg-white px-3 py-2 text-[13px] font-medium text-[#0F766E]"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(getBookmarklet());
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? "Bookmark code copied" : "Copy bookmark code"}
      </button>

      <h2 className="mt-7 text-lg font-semibold">Use it</h2>
      <ol className="mt-2 list-decimal space-y-2 pl-5 text-[14px] text-[#47545C]">
        <li>Open a purchase in ReturnVault and click <strong>Prepare registration</strong>. Review the details.</li>
        <li>Click <strong>Copy autofill packet</strong>, then open the brand's registration page. Or click <strong>Open brand page for autofill</strong>, which copies the packet and opens the page for you. Your details stay on your clipboard and are never put in the link.</li>
        <li>Click <strong>Fill with ReturnVault</strong> in your bookmarks bar. Allow clipboard access if the browser asks. If access is blocked, paste the copied packet into the prompt.</li>
        <li>Check the highlighted fields and the summary, complete anything missing, and submit the form yourself.</li>
      </ol>

      <div className="mt-7 rounded-lg bg-[#FFFBEB] p-4 text-[14px] text-[#78350F]">
        <h2 className="font-semibold">On iPhone</h2>
        <p className="mt-1">
          Bookmarklets are clunky on iPhone. Use Safari to save any page as a bookmark, edit that bookmark, and paste the copied bookmark code into its address. Then type the bookmark's name in Safari's address bar while on the brand page and select it. For most registrations on iPhone, the Copy buttons on each registration field are easier.
        </p>
      </div>

      <h2 className="mt-7 text-lg font-semibold">Privacy</h2>
      <p className="mt-2 text-[14px] text-[#47545C]">
        The bookmark contains no personal information. It reads the registration packet only when you click it, and it never clicks Submit or changes newsletter checkboxes. Your packet contains personal details, so copy something else afterward to clear your clipboard, and use the bookmark only on the manufacturer's official website. The bookmark cannot fill forms inside frames hosted by another website.
      </p>
    </main>
  );
}
