import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { officialUrl } from "../../../src/lib/registration-packet";

/**
 * Opens pages on a brand's own website. A person can type the website, so this
 * never opens a private network address and never leaves the brand's domain.
 */

const MAX_PAGE_BYTES = 1_000_000;
const TIMEOUT_MS = 3500;
const PATHS = ["https://www.{}/", "https://www.{}/support", "https://www.{}/product-registration", "https://{}/"];

export interface PageLink {
  url: string;
  sourceUrl: string;
  label: string;
}

function privateAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  return true;
}

async function fetchOfficialPage(start: string, domain: string, signal: AbortSignal) {
  let url = officialUrl(start, domain);
  for (let redirects = 0; url && redirects < 4; redirects++) {
    const host = new URL(url).hostname;
    const addresses = await dnsLookup(host, { all: true });
    const ipv4 = addresses.filter((a) => a.family === 4);
    if (!ipv4.length || ipv4.some((a) => privateAddress(a.address))) return null;
    const res = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { "User-Agent": "Mozilla/5.0 ReturnVault", Accept: "text/html" },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel();
      url = location ? officialUrl(new URL(location, url).toString(), domain) : null;
      continue;
    }
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    let size = 0;
    while (size < MAX_PAGE_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      html += decoder.decode(value, { stream: true });
    }
    await reader.cancel().catch(() => {});
    return { url, html };
  }
  return null;
}

/** Links on the brand's main pages that look like product registration. */
export async function findRegistrationLinks(domain: string): Promise<PageLink[]> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const pages = await Promise.all(
    PATHS.map((path) =>
      fetchOfficialPage(path.replace("{}", domain), domain, signal).catch(() => null)
    )
  );
  const links = new Map<string, PageLink>();
  const add = (link: PageLink) => {
    if (links.size < 20 && !links.has(link.url)) links.set(link.url, link);
  };
  for (const page of pages) {
    if (!page) continue;
    const title = page.html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? "";
    if (/regist/i.test(title) && !/newsletter/i.test(title)) {
      add({ url: page.url, sourceUrl: page.url, label: title.slice(0, 100) });
    }
    const anchors = page.html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi);
    for (const [, href, inner] of anchors) {
      const label = inner.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
      if (!/regist|warranty/i.test(`${href} ${label}`)) continue;
      const target = href.replace(/&amp;/g, "&");
      if (!URL.canParse(target, page.url)) continue;
      const url = officialUrl(new URL(target, page.url).toString(), domain);
      if (url) add({ url, sourceUrl: page.url, label });
    }
  }
  return Array.from(links.values());
}
