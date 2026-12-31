import { withRegistrationSuggestions } from "./extractor";
import {
  chooseReturnWindow,
  findPrintedReturnDays,
  inferCategoryAndWarranty,
  RETAILER_POLICIES,
} from "./retailers";
import type { ExtractedLineItem, ExtractedReceipt } from "./types";

export type ReceiptField =
  | "storeName"
  | "purchaseDate"
  | "orderNumber"
  | "items"
  | "total";

export interface ParsedReceiptLine {
  text: string;
  confidence: number;
}

const EXTRA_RETAILERS: { name: string; aliases: string[] }[] = [
  { name: "Lowe's", aliases: ["lowe's", "lowes"] },
  { name: "Kroger", aliases: ["kroger"] },
  { name: "Trader Joe's", aliases: ["trader joe's", "trader joes"] },
  { name: "Whole Foods Market", aliases: ["whole foods"] },
  { name: "Publix", aliases: ["publix"] },
  { name: "Safeway", aliases: ["safeway"] },
  { name: "ALDI", aliases: ["aldi"] },
  { name: "Walgreens", aliases: ["walgreens"] },
  { name: "CVS", aliases: ["cvs"] },
  { name: "ShopRite", aliases: ["shoprite", "shop rite"] },
  { name: "Wegmans", aliases: ["wegmans"] },
  { name: "H-E-B", aliases: ["h-e-b"] },
  { name: "Staples", aliases: ["staples"] },
  { name: "Sam's Club", aliases: ["sam's club", "sams club"] },
];

function esc(s: string): string {
  return s.replace(/[^A-Za-z0-9 _-]/g, "\\$&");
}

function findRetailer(text: string): string | null {
  const lower = text.toLowerCase();
  let best: { name: string; index: number } | null = null;
  const candidates = [
    ...RETAILER_POLICIES.map((p) => ({ name: p.canonicalName, aliases: p.aliases })),
    ...EXTRA_RETAILERS,
  ];
  for (const c of candidates) {
    for (const alias of c.aliases) {
      const re = new RegExp("(^|[^a-z0-9])" + esc(alias) + "(?=$|[^a-z0-9])", "i");
      const m = re.exec(lower);
      if (m) {
        const index = m.index + m[1].length;
        if (!best || index < best.index) best = { name: c.name, index };
      }
    }
  }
  return best ? best.name : null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function validDate(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return String(y) + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

export function findDateInLine(line: string): string | null {
  let m = line.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) {
    const d = validDate(+m[1], +m[2], +m[3]);
    if (d) return d;
  }
  m = line.match(/(?:^|[^\d])(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(20\d{2}|\d{2})(?!\d)/);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    // US month/day unless the first number can only be a day.
    const d = a > 12 && b <= 12 ? validDate(+m[3], b, a) : validDate(+m[3], a, b);
    if (d) return d;
  }
  const month =
    "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
  m = line.match(new RegExp("\\b" + month + "\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s*(20\\d{2})\\b", "i"));
  if (m) {
    const d = validDate(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
    if (d) return d;
  }
  m = line.match(new RegExp("\\b(\\d{1,2})\\s+" + month + "\\.?\\s*,?\\s*(20\\d{2})\\b", "i"));
  if (m) {
    const d = validDate(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]);
    if (d) return d;
  }
  return null;
}

/** Fix common OCR confusions only inside tokens that already look like prices. */
function normalizeLine(raw: string): string {
  let line = raw.replace(/\u00a0/g, " ").replace(/\|/g, " ").trim();
  line = line.replace(
    /(^|\s)(\$?)([\dOoIlSB]{1,6})([.,])([\dOoIlS])([\dOoIlS])(?=\s*(?:[A-Z]{1,2}\s*)?$)/g,
    (full, pre: string, dollar: string, whole: string, sep: string, a: string, b: string) => {
      const token = whole + a + b;
      const digits = (token.match(/\d/g) ?? []).length;
      if (digits < 2) return full;
      const fix = (s: string) =>
        s.replace(/[Oo]/g, "0").replace(/[Il]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
      return pre + dollar + fix(whole) + sep + fix(a) + fix(b);
    }
  );
  line = line.replace(/\bSUB\s*T[O0]TAL\b/gi, "SUBTOTAL");
  return line.replace(/[ \t]+/g, " ");
}

function endPrice(line: string): { before: string; value: number; negative: boolean } | null {
  const m = line.match(
    /(^|[\s:$]+)(-\s*)?(\$?)\s*((?:\d{1,3}(?:,\d{3})+)|\d+)([.,])(\d{2})(\s*-)?(?:\s+(?:T|F|N|X|H|NF|TX|A|B|E))?\s*$/
  );
  if (!m) return null;
  const value = Number(m[4].replace(/,/g, "") + "." + m[6]);
  if (!Number.isFinite(value)) return null;
  const before = line.slice(0, m.index ?? 0).trim();
  return { before, value, negative: Boolean(m[2] || m[7]) };
}

const SUMMARY_START =
  /^(?:sub\s*-?\s*total|items?(?:\(s\))?\s+subtotal|merchandise\s+total|order\s+summary|total\b(?!\s+(?:savings|saved))|grand\s+total|order\s+total|amount\s+due|balance\s+due)/i;
const TOTAL_LINE =
  /^(?:grand\s+total|order\s+total|total(?:\s+(?:due|amount|usd|charged))?|amount\s+due|balance\s+due)\b/i;
const NON_ITEM =
  /^(?:sub\s*-?\s*total|total|grand\s+total|sales\s+tax|tax|vat|gst|shipping|delivery|handling|discount|coupon|savings|you\s+saved|instant\s+savings|member\s+savings|promo(?:tion)?|change|cash|visa|master\s*card|amex|american\s+express|discover|debit|credit|payment|paid|tender|amount|balance|tip|gratuity|refund|auth(?:orization)?|approval|card|account|points|rewards|estimated\s+tax)\b/i;

function extractIdentifier(
  line: string,
  next?: string
): { kind: "serial" | "model"; value: string; inlineName: string } | null {
  const re =
    /\b(serial(?:\s*(?:number|no\.?|num))?|s\/n|sn|model(?:\s*(?:number|no\.?|num))?|m\/n|imei)(?:\s*[:#=]\s*|\s+)([A-Z0-9][A-Z0-9./-]*[A-Z0-9])?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    const prefix = line.slice(0, m.index);
    // Only treat the label as an identifier at the start or after a separator.
    if (prefix.trim() && !/[-,(\s]\s*[-,(;|]\s*$/.test(prefix) && !/^[-,(;|]/.test(prefix.trim())) {
      continue;
    }
    let value = m[2] ?? "";
    if (!value && next && /^[A-Z0-9][A-Z0-9./-]{2,}$/i.test(next.trim())) {
      value = next.trim();
    }
    value = value.replace(/[.,;/-]+$/, "");
    if (value.length < 3 || !/\d/.test(value)) continue;
    const label = m[1].toLowerCase();
    return {
      kind: label.startsWith("model") || label === "m/n" ? "model" : "serial",
      value,
      inlineName: prefix.replace(/[\s\-,(;/|]+$/, "").trim(),
    };
  }
  return null;
}

function cleanOrder(value: string | undefined): string | null {
  if (!value) return null;
  const v = value.replace(/[.,;:]+$/, "");
  if (v.length < 4) return null;
  if ((v.match(/\d/g) ?? []).length < 3) return null;
  if (findDateInLine(v)) return null;
  return v;
}

function extractOrder(lines: string[]): { value: string; line: number } {
  const re =
    /\b(?:order\s*\/\s*receipt|order|receipt|invoice|transaction|trans\.?|trx)(?=\s|[:#]|$)(?:\s*(?:number|num|no\.?|id|#))?\s*[:#]?\s*([A-Z0-9][A-Z0-9/-]{2,})/gi;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      const v = cleanOrder(m[1]);
      if (v) return { value: v, line: i };
      break;
    }
    if (/^(?:order(?:\s*\/\s*receipt)?|receipt|invoice|transaction)\s*(?:number|no\.?|id|#)?\s*[:#]?\s*$/i.test(line)) {
      const v = cleanOrder(lines[i + 1]?.trim());
      if (v && !/\s/.test(v)) return { value: v, line: i + 1 };
    }
  }
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(/\b(?:TR|TC|INV)\s*[#:]?\s*(\d[\d\s-]{3,}\d)/);
    if (m) {
      const v = cleanOrder(m[1].trim().split(/\s+/)[0]);
      if (v) return { value: v, line: i };
    }
    const amazon = lines[i].match(/\b\d{3}-\d{7}-\d{7}\b/);
    if (amazon) return { value: amazon[0], line: i };
  }
  return { value: "", line: -1 };
}

function round(n: number): number {
  return Math.round(Number((n * 100).toFixed(6))) / 100;
}

interface Draft {
  name: string;
  lineTotal: number;
  quantity: number;
  unitPrice: number | null;
  serial: string;
  model: string;
  low: boolean;
}

function cleanName(raw: string): string {
  let s = raw.trim();
  s = s.replace(/^[-•*·>]+\s*/, "");
  // Leading SKU / UPC codes, e.g. "123456 DEWALT DRILL" or "072-04-2190 TOWELS".
  s = s.replace(/^(?:[A-Z]\s+)?(?:\d{3}-\d{2}-\d{4}|\d{5,14})\s+/, "");
  // Trailing UPC (Walmart): "GV WHL MILK 078742351046 F"
  s = s.replace(/\s+\d{8,14}(?:\s+[FTNXO])?$/, "");
  s = s.replace(/[\s:\-–—.,;]+$/, "").replace(/\s+/g, " ").trim();
  return s;
}

function plausibleName(s: string): boolean {
  const letters = (s.match(/[A-Za-z]/g) ?? []).length;
  return letters >= 2 && letters / Math.max(1, s.replace(/\s/g, "").length) >= 0.4;
}

const HEADER_NOISE =
  /^(?:welcome|thank|receipt|sales receipt|customer copy|order confirmation|digital order|store\b|tel\b|phone|www\.|https?:|from:|to:|subject:|date:|hello|hi\b|dear\b|items?\b|qty\b|description)/i;

export function parseReceiptText(
  text: string,
  options: { lines?: ParsedReceiptLine[]; confidence?: number } = {}
): ExtractedReceipt {
  const lines: string[] = [];
  const conf: number[] = [];
  const confByText = new Map<string, number>();
  for (const l of options.lines ?? []) {
    confByText.set(normalizeLine(l.text), l.confidence);
  }
  for (const raw of text.split(/\r?\n/)) {
    const n = normalizeLine(raw);
    if (!n) continue;
    lines.push(n);
    conf.push(confByText.get(n) ?? options.confidence ?? 100);
  }

  const low = new Set<ReceiptField>();

  // Store: email sender/subject first, then the receipt header.
  let storeName = "";
  for (const l of lines.filter((x) => /^(from|subject)\s*:/i.test(x))) {
    const r = findRetailer(l);
    if (r) {
      storeName = r;
      break;
    }
  }
  if (!storeName) {
    for (let i = 0; i < Math.min(8, lines.length); i += 1) {
      // Ignore priced product lines (e.g. an Apple AirTag bought at another store).
      if (endPrice(lines[i]) && !/^(?:sold by|store|merchant)/i.test(lines[i])) continue;
      const r = findRetailer(lines[i]);
      if (r) {
        storeName = r;
        if (conf[i] < 65) low.add("storeName");
        break;
      }
    }
  }
  if (!storeName) {
    for (const l of lines) {
      if (endPrice(l)) continue;
      if (/\.(?:com|net|org)\b|thank you for shopping|thanks for shopping/i.test(l)) {
        const r = findRetailer(l);
        if (r) {
          storeName = r;
          break;
        }
      }
    }
  }
  if (!storeName) {
    const labeled = lines.find((l) => /^(?:store|merchant|sold by|seller)\s*:\s*\S/i.test(l));
    const from = lines.find((l) => /^from\s*:/i.test(l));
    if (labeled) {
      storeName = labeled.replace(/^[^:]+:\s*/, "").trim();
    } else if (from) {
      const sender = from.replace(/^from\s*:\s*/i, "").replace(/<[^>]*>/g, "").replace(/["']/g, "").trim();
      if (sender && !sender.includes("@")) storeName = sender;
    }
  }
  if (!storeName) {
    for (let i = 0; i < Math.min(3, lines.length); i += 1) {
      const l = lines[i];
      if (
        endPrice(l) ||
        findDateInLine(l) ||
        HEADER_NOISE.test(l) ||
        /^\d/.test(l) ||
        !plausibleName(l) ||
        /\b(street|st\.|ave|avenue|road|rd\.|blvd|mall)\b/i.test(l)
      ) continue;
      storeName = l.replace(/\s+#\s*\d+.*$/, "").replace(/[^A-Za-z0-9&'. -]/g, "").trim();
      low.add("storeName");
      break;
    }
  }
  if (!storeName) low.add("storeName");

  // Date: prefer labeled purchase/order dates; avoid return, delivery and expiry dates.
  let purchaseDate = "";
  const candidates: { d: string; i: number; score: number }[] = [];
  lines.forEach((l, i) => {
    let d = findDateInLine(l);
    let idx = i;
    if (!d && /^(?:order\s+date|purchase\s+date|date|ordered(?:\s+on)?|date\s+of\s+purchase|placed)\s*:?\s*$/i.test(l)) {
      d = lines[i + 1] ? findDateInLine(lines[i + 1]) : null;
      idx = i + 1;
    }
    if (!d) return;
    let score = 10;
    if (/\b(order(?:ed)?(?:\s+date|\s+placed|\s+on)?|purchase(?:d)?(?:\s+date|\s+on)?|date\s+of\s+purchase|transaction\s+date|sale\s+date)\b/i.test(l)) score = 30;
    else if (/^date\b/i.test(l)) score = 25;
    if (/\b(returns?|returned|expir\w*|exp\.?|valid|delivery|delivered|arriving|ship(?:ped|ping)?|due|warranty\s+end)\b/i.test(l)) score = 0;
    candidates.push({ d, i: idx, score });
  });
  if (candidates.length) {
    const best = candidates.reduce((a, b) => (b.score > a.score ? b : a));
    purchaseDate = best.d;
    if (best.score === 0 || conf[best.i] < 65) low.add("purchaseDate");
  } else {
    low.add("purchaseDate");
  }

  const order = extractOrder(lines);
  if (!order.value || (order.line >= 0 && conf[order.line] < 65)) low.add("orderNumber");

  let subtotal: number | null = null;
  let tax: number | null = null;
  let total: number | null = null;
  let totalIdx = -1;
  let totalScore = -1;

  const amountFor = (i: number): number | null => {
    const p = endPrice(lines[i]);
    if (p) return p.value;
    const next = lines[i + 1];
    if (next && /^\$?\s*[\d,]+\.\d{2}$/.test(next)) {
      const q = endPrice(next);
      if (q) return q.value;
    }
    return null;
  };

  lines.forEach((l, i) => {
    const clean = l.replace(/^[*\s>]+/, "");
    if (/^(?:sub\s*-?\s*total|items?(?:\(s\))?\s+subtotal|merchandise\s+total)\b/i.test(clean)) {
      const v = amountFor(i);
      if (v !== null && subtotal === null) subtotal = v;
    } else if (/^(?:sales\s+tax|estimated\s+tax(?:\s+to\s+be\s+collected)?|tax|vat)\b/i.test(clean)) {
      const v = amountFor(i);
      if (v !== null && tax === null) tax = v;
    } else if (TOTAL_LINE.test(clean) && !/^total\s+(?:savings|saved|discount|items|number)/i.test(clean)) {
      const v = amountFor(i);
      if (v !== null) {
        const score = /^(?:grand\s+total|order\s+total)/i.test(clean) ? 3 : 2;
        if (score > totalScore) {
          total = v;
          totalIdx = i;
          totalScore = score;
        }
      }
    }
  });
  if (total === null || (totalIdx >= 0 && conf[totalIdx] < 65)) low.add("total");

  const drafts: Draft[] = [];
  let pendingName = "";
  let pendingQty: number | null = null;
  let pendingUnit: number | null = null;
  let inSummary = false;
  const globalIds: { kind: "serial" | "model"; value: string }[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    const clean = l.replace(/^[-•*·>]\s*/, "").trim();

    const id = extractIdentifier(clean, lines[i + 1]);
    if (id && !id.inlineName) {
      const target = drafts[drafts.length - 1];
      if (target && !inSummary) {
        if (id.kind === "serial") target.serial = target.serial ? target.serial + ", " + id.value : id.value;
        else target.model = target.model || id.value;
      } else {
        globalIds.push({ kind: id.kind, value: id.value });
      }
      if (!clean.toLowerCase().includes(id.value.toLowerCase()) && lines[i + 1]?.trim() === id.value) i += 1;
      continue;
    }

    if (SUMMARY_START.test(clean)) {
      if (drafts.length > 0) inSummary = true;
      pendingName = "";
      continue;
    }
    if (/^(?:items?|your\s+items|items\s+ordered|order\s+details)\s*:?$/i.test(clean)) {
      if (drafts.length === 0) inSummary = false;
      pendingName = "";
      continue;
    }
    if (inSummary) continue;

    const qtyDetail = clean.match(/^(?:qty\.?|quantity)\s*[:#]?\s*(\d{1,3})(?:\s*(?:x|@)\s*\$?\s*(\d+(?:,\d{3})*\.\d{2}))?\s*$/i);
    if (qtyDetail) {
      const q = Math.max(1, parseInt(qtyDetail[1], 10));
      const unit = qtyDetail[2] ? Number(qtyDetail[2].replace(/,/g, "")) : null;
      if (pendingName) {
        pendingQty = q;
        pendingUnit = unit;
      } else if (drafts.length) {
        const prev = drafts[drafts.length - 1];
        prev.quantity = q;
        if (unit !== null) prev.unitPrice = unit;
      }
      continue;
    }

    // "2 @ 3.49", optional line total, or weighted grocery "1.24 lb @ 1.99/lb"
    const atDetail = clean.match(/^(\d{1,3}(?:\.\d+)?)\s*(?:lb|lbs|kg|oz|ea)?\s*@\s*\$?\s*(\d+(?:,\d{3})*\.\d{2})(?:\s*\/\s*(?:lb|ea|kg|oz))?(?:\s+\$?\s*(\d+(?:,\d{3})*\.\d{2}))?\s*(?:[FTN])?\s*$/i);
    if (atDetail) {
      const q = Number(atDetail[1]);
      const unit = Number(atDetail[2].replace(/,/g, ""));
      const whole = Number.isInteger(q) && q > 0;
      if (pendingName && atDetail[3] !== undefined) {
        drafts.push({
          name: pendingName,
          lineTotal: Number(atDetail[3].replace(/,/g, "")),
          quantity: whole ? q : 1,
          unitPrice: whole ? unit : null,
          serial: "",
          model: "",
          low: conf[i] < 65,
        });
        pendingName = "";
      } else if (drafts.length && !pendingName && whole) {
        const prev = drafts[drafts.length - 1];
        prev.quantity = q;
        prev.unitPrice = unit;
      }
      continue;
    }

    if (NON_ITEM.test(clean)) {
      pendingName = "";
      continue;
    }

    const p = endPrice(clean);
    if (p) {
      if (p.negative || p.value <= 0) {
        pendingName = "";
        continue;
      }
      let name = p.before;
      let quantity = pendingQty ?? 1;
      let unitPrice: number | null = pendingUnit;

      const at = name.match(/^(.*?)\s*(\d{1,3})\s*@\s*\$?\s*(\d+(?:,\d{3})*\.\d{2})$/);
      if (at) {
        quantity = parseInt(at[2], 10) || 1;
        unitPrice = Number(at[3].replace(/,/g, ""));
        name = at[1];
      }
      const suffix = name.match(/\s*\(?\s*(?:qty\.?|quantity)\s*[:#]?\s*(\d{1,3})\s*\)?$/i);
      if (suffix) {
        quantity = parseInt(suffix[1], 10) || 1;
        name = name.slice(0, suffix.index).trim();
      } else {
        const xSuffix = name.match(/\s+[x×]\s*(\d{1,2})$/i);
        if (xSuffix) {
          quantity = parseInt(xSuffix[1], 10) || 1;
          name = name.slice(0, xSuffix.index).trim();
        }
      }
      const prefix = name.match(/^(\d{1,2})\s*[x×]\s*(.+)$/i);
      if (prefix) {
        quantity = parseInt(prefix[1], 10) || 1;
        name = prefix[2];
      }

      name = name.replace(/^(?:price|item\s+price|line\s+total)$/i, "");
      let inlineSerial = "";
      let inlineModel = "";
      if (id?.inlineName) {
        const idx = name.search(/\b(?:serial|s\/n|sn|model|m\/n|imei)\b/i);
        if (idx > 0) name = name.slice(0, idx);
        if (id.kind === "serial") inlineSerial = id.value;
        else inlineModel = id.value;
      }
      name = cleanName(name);
      if (!name && pendingName) name = pendingName;

      if (plausibleName(name) && !NON_ITEM.test(name) && !findDateInLine(name)) {
        drafts.push({
          name,
          lineTotal: p.value,
          quantity,
          unitPrice,
          serial: inlineSerial,
          model: inlineModel,
          low: conf[i] < 65,
        });
      }
      pendingName = "";
      pendingQty = null;
      pendingUnit = null;
      continue;
    }

    // A non-priced line may be the name of a multi-line item.
    if (
      plausibleName(clean) &&
      !findDateInLine(clean) &&
      !HEADER_NOISE.test(clean) &&
      !/^(?:sku|dpci|upc|part|size|color|sold by|order|transaction|date|store)\b/i.test(clean)
    ) {
      const ahead = lines.slice(i + 1, i + 4);
      for (const a of ahead) {
        const ap = endPrice(a);
        if (ap) {
          if (/^(?:price|item price|line total)?$/i.test(ap.before) || /^\d/.test(a) && a.includes("@")) {
            pendingName = cleanName(clean);
          }
          break;
        }
        if (/^(?:qty\.?|quantity)\s*[:#]?\s*\d+\s*$/i.test(a)) {
          pendingName = cleanName(clean);
          break;
        }
        if (/^\d+(?:\.\d+)?\s*(?:lb|lbs|kg|oz)?\s*@/i.test(a)) {
          pendingName = cleanName(clean);
          break;
        }
        break;
      }
    }
  }

  if (drafts.length === 1) {
    for (const g of globalIds) {
      if (g.kind === "serial" && !drafts[0].serial) drafts[0].serial = g.value;
      if (g.kind === "model" && !drafts[0].model) drafts[0].model = g.value;
    }
  }

  const items: ExtractedLineItem[] = drafts.map((d) => {
    let price = d.lineTotal;
    let mismatch = false;
    if (d.quantity > 1) {
      if (d.unitPrice !== null && Math.abs(d.unitPrice * d.quantity - d.lineTotal) <= 0.02) {
        price = d.unitPrice;
      } else if (d.unitPrice !== null && Math.abs(d.unitPrice - d.lineTotal) <= 0.02) {
        price = d.unitPrice;
      } else {
        price = round(d.lineTotal / d.quantity);
        if (d.unitPrice !== null) mismatch = true;
      }
    }
    const inferred = inferCategoryAndWarranty(d.name, storeName);
    return {
      itemName: d.name,
      category: inferred.category,
      price,
      quantity: d.quantity,
      suggestedWarrantyMonths: inferred.warrantyMonths,
      warrantyReason: inferred.warrantyReason,
      serialNumber: d.serial || null,
      modelNumber: d.model || null,
      lowConfidence: d.low || mismatch,
    };
  });

  const itemSum = round(drafts.reduce((s, d) => s + d.lineTotal, 0));
  let sumMatches: boolean | null = null;
  if (items.length) {
    if (subtotal !== null) sumMatches = Math.abs(itemSum - subtotal) <= 0.02;
    else if (total !== null) {
      sumMatches =
        Math.abs(itemSum - total) <= 0.02 ||
        (tax !== null && Math.abs(itemSum + tax - total) <= 0.02);
    }
  }
  if (!items.length || sumMatches === false) low.add("items");
  if (typeof options.confidence === "number" && options.confidence < 60) {
    low.add("items");
    for (const it of items) it.lowConfidence = true;
  }

  const ret = chooseReturnWindow(
    findPrintedReturnDays(lines.join("\n")),
    storeName,
    items.map((i) => i.category)
  );
  return withRegistrationSuggestions({
    storeName,
    orderNumber: order.value,
    purchaseDate,
    suggestedReturnDays: ret.days,
    returnPolicyReason: ret.reason,
    extractionEngine: "browser-ocr",
    confidenceNote:
      "Read on this device. Compare the details with your receipt; highlighted fields were missing or hard to read.",
    items,
    subtotal,
    tax,
    total,
    lowConfidenceFields: Array.from(low),
  });
}
