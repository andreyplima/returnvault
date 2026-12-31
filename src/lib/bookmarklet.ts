/* This function is serialized into a bookmarklet and must remain self-contained. */
async function returnVaultAutofill() {
  type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  type Packet = Record<string, string>;

  const names: Record<string, string> = {
    firstName: "First name", lastName: "Last name", fullName: "Full name",
    email: "Email", phone: "Phone", address1: "Street address",
    address2: "Apartment / suite", city: "City", state: "State / province",
    postalCode: "ZIP / postal code", country: "Country", brand: "Brand",
    productName: "Product", productType: "Product type", modelNumber: "Model number",
    serialNumber: "Serial number", manufactureDate: "Manufacture date",
    purchaseDate: "Purchase date", store: "Store", price: "Price",
    orderNumber: "Order number", purchaseMonth: "Purchase month",
    purchaseDay: "Purchase day", purchaseYear: "Purchase year",
  };

  function overlay(title: string, lines: [string, string, string][]) {
    document.getElementById("returnvault-autofill-summary")?.remove();
    const box = document.createElement("div");
    box.id = "returnvault-autofill-summary";
    box.setAttribute("role", "status");
    box.style.cssText =
      "position:fixed;z-index:2147483647;right:16px;bottom:16px;width:340px;max-width:calc(100vw - 32px);max-height:65vh;overflow:auto;background:#fff;color:#12191c;border:1px solid #cbd5d1;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.22);padding:14px 16px;font:13px/1.45 system-ui,sans-serif;text-align:left;";
    const h = document.createElement("div");
    h.textContent = title;
    h.style.cssText = "font-weight:700;font-size:15px;margin-bottom:8px;";
    box.appendChild(h);
    for (const [label, value, color] of lines) {
      if (!value) continue;
      const p = document.createElement("div");
      p.style.cssText = "margin:6px 0;color:" + color + ";";
      const b = document.createElement("strong");
      b.textContent = label + ": ";
      p.appendChild(b);
      p.appendChild(document.createTextNode(value));
      box.appendChild(p);
    }
    const note = document.createElement("div");
    note.textContent = "Review every field. ReturnVault did not submit this form.";
    note.style.cssText = "margin:10px 0 8px;color:#47545c;";
    box.appendChild(note);
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    close.style.cssText = "background:#0f766e;color:white;border:0;border-radius:5px;padding:5px 12px;cursor:pointer;";
    close.addEventListener("click", () => box.remove());
    box.appendChild(close);
    document.body.appendChild(box);
  }

  function parse(raw: string | null | undefined): Packet | null {
    if (!raw || raw.length > 30000) return null;
    try {
      let s = raw.trim();
      const idx = s.indexOf("#rv=");
      if (idx >= 0) s = s.slice(idx + 4).split("&")[0];
      else if (s.startsWith("rv=")) s = s.slice(3);
      if (!s.startsWith("{")) {
        s = decodeURIComponent(s).replace(/-/g, "+").replace(/_/g, "/");
        while (s.length % 4) s += "=";
        const bin = atob(s);
        s = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
      }
      const data = JSON.parse(s);
      if (!data || data.rv !== 1 || !data.f || typeof data.f !== "object" || Array.isArray(data.f)) return null;
      const out: Packet = {};
      for (const k of Object.keys(names)) {
        const v = data.f[k];
        if (typeof v === "string" || typeof v === "number") out[k] = String(v).slice(0, 500);
      }
      return out;
    } catch {
      return null;
    }
  }

  let packet: Packet | null = null;
  if (location.hash.startsWith("#rv=")) {
    packet = parse(location.hash);
    if (packet) {
      try {
        history.replaceState(history.state, "", location.pathname + location.search);
      } catch {
        // Leave the fragment if the page prevents changing history.
      }
    }
  }
  if (!packet) {
    try {
      packet = parse(await navigator.clipboard.readText());
    } catch {
      // Clipboard access can be blocked by the browser or the website.
    }
  }
  if (!packet) {
    const pasted = window.prompt(
      "ReturnVault: paste the autofill packet copied from ReturnVault."
    );
    if (pasted === null) return;
    packet = parse(pasted);
  }
  if (!packet) {
    overlay("ReturnVault could not read a packet", [[
      "Next step",
      'Open ReturnVault, choose "Prepare registration", then copy the autofill packet.',
      "#b45309",
    ]]);
    return;
  }
  const p: Packet = packet;
  p.fullName = [p.firstName, p.lastName].filter(Boolean).join(" ");
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.purchaseDate || "");
  if (dateParts) {
    p.purchaseYear = dateParts[1];
    p.purchaseMonth = dateParts[2];
    p.purchaseDay = dateParts[3];
  }

  function norm(s: string): string {
    return (s || "")
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .toLowerCase()
      .replace(/s\s*\/\s*n/g, " serial ")
      .replace(/m\s*\/\s*n/g, " model ")
      .replace(/e-mail/g, " email ")
      .replace(/[^a-z0-9/]+/g, " ")
      .replace(/\//g, (c, offset, whole) => {
        // Keep date-format separators, which are detected separately below.
        return /[dmy]/.test(whole[offset - 1] || "") && /[dmy]/.test(whole[offset + 1] || "") ? "/" : " ";
      })
      .replace(/\s+/g, " ")
      .trim();
  }

  // Specific fields come before general ones.
  const rules: [string, string[]][] = [
    ["email", ["email", "email address", "confirm email", "confirm email address", "reenter email", "verify email", "customer email", "e mail"]],
    ["serialNumber", ["serial", "serial number", "serial no", "serial num", "sn", "ser no", "product serial", "product serial number", "device serial", "serialnumber", "serial id", "imei"]],
    ["modelNumber", ["model", "model number", "model no", "model num", "modelname", "model name", "modelnumber", "product model", "mn", "style number"]],
    ["manufactureDate", ["manufacture date", "manufacturing date", "manufactured date", "date of manufacture", "mfg date", "mfd", "production date"]],
    ["purchaseMonth", ["purchase month", "month purchased", "purchase date month", "purchased month", "date purchased month"]],
    ["purchaseDay", ["purchase day", "day purchased", "purchase date day", "purchased day", "date purchased day"]],
    ["purchaseYear", ["purchase year", "year purchased", "purchase date year", "purchased year", "date purchased year"]],
    ["purchaseDate", ["purchase date", "purchased date", "date of purchase", "purchase", "purchased on", "purchased", "date purchased", "buy date", "buying date", "order date", "sale date", "invoice date", "acquisition date", "when did you purchase", "purchasedate", "purchase dt"]],
    ["firstName", ["first name", "firstname", "given name", "fname", "forename", "customer first name"]],
    ["lastName", ["last name", "lastname", "surname", "family name", "lname", "customer last name"]],
    ["phone", ["phone", "phone number", "telephone", "telephone number", "tel", "mobile", "mobile phone", "mobile number", "cell phone", "cellphone", "contact number", "phonenumber", "daytime phone"]],
    ["address2", ["address line 2", "address 2", "address2", "addr 2", "addr2", "apartment", "apt", "suite", "unit number", "street 2", "street address 2"]],
    ["postalCode", ["zip", "zip code", "zipcode", "postal", "postal code", "postcode", "post code", "zip postal code", "postal zip code"]],
    ["city", ["city", "town", "locality", "suburb", "address city"]],
    ["state", ["state", "province", "region", "state province", "address state", "state region"]],
    ["country", ["country", "country region", "nation", "country code"]],
    ["address1", ["address", "address line 1", "address 1", "address1", "street", "street address", "street address 1", "addr", "addr 1", "addr1", "mailing address", "home address", "addressline1"]],
    ["orderNumber", ["order number", "order no", "order id", "order", "ordernumber", "invoice", "invoice number", "invoice no", "receipt number", "transaction id", "transaction number"]],
    ["store", ["store", "store name", "retailer", "retailer name", "place of purchase", "purchased from", "purchased at", "purchase location", "purchase place", "dealer", "dealer name", "seller", "merchant", "shop", "where did you buy", "where purchased", "bought from", "purchase store"]],
    ["price", ["price", "purchase price", "purchase amount", "amount paid", "cost", "paid", "purchase cost", "item price", "product price"]],
    ["productType", ["product type", "product category", "category", "product kind", "type of product", "device type", "product group"]],
    ["productName", ["product name", "product", "item name", "item", "product description"]],
    ["brand", ["brand", "brand name", "manufacturer", "make", "product brand"]],
    ["fullName", ["full name", "fullname", "your name", "customer name", "owner name", "name", "contact name", "registered name"]],
  ];
  const autocomplete: Record<string, string> = {
    "given-name": "firstName",
    "family-name": "lastName",
    "name": "fullName",
    "email": "email",
    "tel": "phone",
    "tel-national": "phone",
    "street-address": "address1",
    "address-line1": "address1",
    "address-line2": "address2",
    "address-level2": "city",
    "address-level1": "state",
    "postal-code": "postalCode",
    "country": "country",
    "country-name": "country",
  };

  function distance(a: string, b: string): number {
    if (Math.abs(a.length - b.length) > 1) return 2;
    const m: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
      Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
    );
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1,
          m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          m[i][j] = Math.min(m[i][j], m[i - 2][j - 2] + 1);
        }
      }
    }
    return m[a.length][b.length];
  }


  function ignored(n: string): boolean {
    // Searchable purchase fields are registration fields, not site search.
    if (/\b(place of purchase|retailer|where did you buy|purchased from)\b/.test(n)) {
      n = n.replace(/\bsearch\b/g, " ").trim();
    }
    return /\b(search|captcha|coupon|promo|password|newsletter|subscribe|birth|birthday|dob|credit card|card number|cvv|shipping address 2|company|business name|referral|gift)\b/.test(n);
  }

  function match(raw: string): { key: string; score: number } | null {
    const n = norm(raw);
    if (!n || ignored(n)) return null;
    const padded = " " + n + " ";
    const compact = n.replace(/ /g, "");
    let best: { key: string; score: number } | null = null;
    for (let i = 0; i < rules.length; i++) {
      const [key, synonyms] = rules[i];
      for (const syn of synonyms) {
        let score = 0;
        const sc = syn.replace(/ /g, "");
        if (n === syn || compact === sc) score = 100 + syn.length / 100;
        else if (syn.length >= 3 && padded.includes(" " + syn + " ")) {
          // Generic words embedded in longer descriptions are weak signals.
          const generic = ["name", "product", "item", "order", "make", "state", "region", "purchase", "purchase date"].includes(syn) && syn !== "purchase date";
          score = (generic ? 35 : 60) + Math.min(syn.length, 30) / 10;
        } else if (sc.length >= 6 && compact === sc) {
          score = 90;
        } else if (sc.length >= 6 && (compact.endsWith(sc) || compact.startsWith(sc)) && n.indexOf(" ") < 0) {
          score = 65;
        }
        if (!score && syn.length >= 6) {
          if (distance(n, syn) <= 1) score = 55;
          else {
            const sw = syn.split(" ");
            if (sw.length === 1) {
              for (const word of n.split(" ")) {
                if (word.length >= 6 && distance(word, syn) <= 1) {
                  score = 45;
                  break;
                }
              }
            }
          }
        }
        if (score && ["address2", "manufactureDate", "purchaseMonth", "purchaseDay", "purchaseYear"].includes(key)) {
          score += 15;
        }
        if (score > (best?.score ?? 0)) best = { key, score };
      }
    }
    // "Date of purchase (MM/DD/YYYY)" etc. are covered above.
    return best;
  }

  const fields: Field[] = [];
  function collect(root: Document | ShadowRoot | Element) {
    const all = root.querySelectorAll("*");
    for (const el of Array.from(all)) {
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
        fields.push(el);
      }
      if (el.shadowRoot) collect(el.shadowRoot);
      if (el instanceof HTMLIFrameElement) {
        try {
          if (el.contentDocument) collect(el.contentDocument);
        } catch {
          // Cross-origin frames cannot be read.
        }
      }
    }
  }
  collect(document);

  function labels(el: Field): string[] {
    const out: string[] = [];
    const aria = el.getAttribute("aria-label");
    if (aria) out.push(aria);
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const root = el.getRootNode() as Document | ShadowRoot;
      const t = by.split(/\s+/).map((id) => root.getElementById?.(id)?.textContent || "").join(" ").trim();
      if (t) out.push(t);
    }
    if (el.labels) {
      let associated = Array.from(el.labels);
      // Some sites reuse the same id for several date or address inputs.
      if (el.id) {
        const root = el.getRootNode() as Document | ShadowRoot;
        const duplicates = Array.from(root.querySelectorAll("[id]")).filter((x) => x.id === el.id).length > 1;
        if (duplicates) {
          let parent = el.parentElement;
          while (parent) {
            const controls = Array.from(parent.querySelectorAll("input,select,textarea"))
              .filter((x) => (x as HTMLInputElement).type !== "hidden");
            if (controls.length > 1) break;
            const local = Array.from(parent.querySelectorAll("label"));
            if (local.length) {
              associated = local;
              break;
            }
            parent = parent.parentElement;
          }
        }
      }
      for (const l of associated) {
        // Avoid including option text when a select is wrapped by its label.
        const clone = l.cloneNode(true) as HTMLElement;
        clone.querySelectorAll("select, option, input, textarea, button").forEach((x) => x.remove());
        const t = (clone.textContent || "").trim();
        if (t) out.push(t);
      }
    }
    if (!out.length) {
      const prev = el.previousElementSibling;
      if (prev && ["LABEL", "SPAN", "DIV", "P", "DT"].includes(prev.tagName)) {
        const t = (prev.textContent || "").trim();
        if (t && t.length < 80 && !prev.querySelector("input,select,textarea")) out.push(t);
      }
    }
    return out;
  }

  const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const states: Record<string, string> = {
    AL:"Alabama", AK:"Alaska", AZ:"Arizona", AR:"Arkansas", CA:"California", CO:"Colorado",
    CT:"Connecticut", DE:"Delaware", DC:"District of Columbia", FL:"Florida", GA:"Georgia",
    HI:"Hawaii", ID:"Idaho", IL:"Illinois", IN:"Indiana", IA:"Iowa", KS:"Kansas", KY:"Kentucky",
    LA:"Louisiana", ME:"Maine", MD:"Maryland", MA:"Massachusetts", MI:"Michigan", MN:"Minnesota",
    MS:"Mississippi", MO:"Missouri", MT:"Montana", NE:"Nebraska", NV:"Nevada", NH:"New Hampshire",
    NJ:"New Jersey", NM:"New Mexico", NY:"New York", NC:"North Carolina", ND:"North Dakota",
    OH:"Ohio", OK:"Oklahoma", OR:"Oregon", PA:"Pennsylvania", RI:"Rhode Island", SC:"South Carolina",
    SD:"South Dakota", TN:"Tennessee", TX:"Texas", UT:"Utah", VT:"Vermont", VA:"Virginia",
    WA:"Washington", WV:"West Virginia", WI:"Wisconsin", WY:"Wyoming",
  };

  function formatted(key: string, el: Field, descriptor: string): string {
    const value = p[key] || "";
    if (!value) return "";
    if (key === "purchaseDate" || key === "manufactureDate") {
      let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
      if (!m) {
        const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
        if (us) m = [value, us[3], us[1].padStart(2, "0"), us[2].padStart(2, "0")] as unknown as RegExpExecArray;
      }
      if (!m) return value;
      const y = m[1], mo = m[2], d = m[3];
      if (el instanceof HTMLInputElement) {
        if (el.type === "date") return y + "-" + mo + "-" + d;
        if (el.type === "month") return y + "-" + mo;
      }
      const hint = descriptor.toLowerCase();
      const f = /(yyyy|yy|mm|dd|mmm+|mon)[\s./-](yyyy|yy|mm|dd|mmm+|mon)[\s./-](yyyy|yy|mm|dd)/i.exec(hint);
      if (f) {
        const sep = /[./-]/.exec(f[0])?.[0] || "/";
        return [f[1], f[2], f[3]].map((part) => {
          if (part === "yyyy") return y;
          if (part === "yy") return y.slice(-2);
          if (part === "dd") return d;
          if (part === "mmm" || part === "mon") return months[Number(mo) - 1].slice(0, 3);
          if (part === "mmmm") return months[Number(mo) - 1];
          return mo;
        }).join(sep);
      }
      if (el instanceof HTMLInputElement && el.maxLength === 8) return mo + d + y;
      if (el instanceof HTMLSelectElement) return y + "-" + mo + "-" + d;
      return mo + "/" + d + "/" + y;
    }
    return value;
  }

  function simple(s: string): string {
    return (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function chooseOption(el: HTMLSelectElement, key: string, value: string): string | null {
    const aliases = new Set<string>([simple(value)]);
    const add = (s: string) => { if (s) aliases.add(simple(s)); };
    if (key === "state") {
      for (const [abbr, full] of Object.entries(states)) {
        if (simple(value) === simple(abbr) || simple(value) === simple(full)) {
          add(abbr); add(full);
        }
      }
    }
    if (key === "country" && ["us", "usa", "united states", "united states of america"].includes(simple(value))) {
      ["US", "USA", "United States", "United States of America", "+1"].slice(0, 4).forEach(add);
    }
    if (key === "purchaseMonth" || key === "purchaseDay") {
      add(String(Number(value)));
      if (key === "purchaseMonth") {
        const month = months[Number(value) - 1];
        if (month) { add(month); add(month.slice(0, 3)); }
      }
    }
    if (key === "purchaseDate" && dateParts) {
      const y = dateParts[1], m = dateParts[2], d = dateParts[3];
      [m + "/" + d + "/" + y, d + "/" + m + "/" + y, m + "-" + d + "-" + y].forEach(add);
    }
    const options = Array.from(el.options).filter((o) => !o.disabled);
    for (const o of options) {
      if (aliases.has(simple(o.value)) || aliases.has(simple(o.text))) return o.value;
    }
    if (key === "store" || key === "productType" || key === "brand" || key === "productName") {
      const v = simple(value);
      const candidates = options.filter((o) => {
        const t = simple(o.text);
        return o.value !== "" && t.length >= 3 &&
          ((" " + v + " ").includes(" " + t + " ") || (" " + t + " ").includes(" " + v + " "));
      });
      if (candidates.length) {
        candidates.sort((a, b) => b.text.length - a.text.length);
        // Prefer the longest matching store, e.g. remove generic suffixes.
        return candidates[0].value;
      }
      const tokens = v.split(" ").filter((t) => t.length > 3).map((t) => t.replace(/s$/, ""));
      let best: HTMLOptionElement | null = null;
      let bestScore = 0;
      for (const o of options) {
        if (!o.value) continue;
        const ot = simple(o.text).split(" ").map((t) => t.replace(/s$/, ""));
        const score = tokens.filter((t) => ot.includes(t)).length;
        if (score > bestScore) { best = o; bestScore = score; }
      }
      if (best) return best.value;
    }
    return null;
  }

  const filled: string[] = [];
  const filledKeys = new Set<string>();
  const failed: string[] = [];
  const unrecognized: string[] = [];

  for (const el of fields) {
    if (el.disabled || el.closest("#returnvault-autofill-summary")) continue;
    if (!(el instanceof HTMLSelectElement) && el.readOnly) continue;
    if (el instanceof HTMLInputElement) {
      const type = (el.type || "text").toLowerCase();
      if (!["text", "email", "tel", "date", "month", "number", ""].includes(type)) continue;
    }
    const style = (el.ownerDocument.defaultView || window).getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || el.getClientRects().length === 0) continue;

    const labelTexts = labels(el);
    const auto = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/).pop() || "";
    const attrs = [
      el.getAttribute("name") || "",
      el.id || "",
      el.getAttribute("placeholder") || "",
      el.getAttribute("title") || "",
      el.getAttribute("data-testid") || "",
    ];
    const descriptor = [...labelTexts, ...attrs].join(" ");
    if ([...labelTexts, attrs[0], attrs[1]].some((s) => ignored(norm(s)))) continue;
    if (el.closest("form[role=search]") || el.getAttribute("role") === "searchbox") continue;

    let key = autocomplete[auto] || "";
    if (!key) {
      let best = 0;
      const sources: [string, number][] = [
        ...labelTexts.map((s): [string, number] => [s, 12]),
        [attrs[0], 6], [attrs[1], 5], [attrs[2], 2], [attrs[3], 1], [attrs[4], 1],
      ];
      for (const [source, weight] of sources) {
        const m = match(source);
        if (m && m.score + weight > best) {
          best = m.score + weight;
          key = m.key;
        }
      }
    }
    if (!key && el instanceof HTMLInputElement) {
      if (el.type === "email") key = "email";
      if (el.type === "tel" && !/(mm|dd|yy|yyyy)[/.\-]/.test(descriptor.toLowerCase()) && !/date/i.test(descriptor)) key = "phone";
      if (!key && /(mm|dd)[/.\-](dd|mm)[/.\-]yy|yyyy[/.\-]mm/.test(descriptor.toLowerCase())) key = "purchaseDate";
    }
    if (key === "phone" && /(mm|dd|yy)[/.\-](dd|mm|yy)|date/.test(descriptor.toLowerCase())) {
      key = /purchase|bought|order/.test(descriptor.toLowerCase()) ? "purchaseDate" : "";
    }
    const display = labelTexts[0] || el.getAttribute("placeholder") || el.getAttribute("name") || el.id || "Unnamed field";
    if (!key) {
      if (!el.value && (el.required || labelTexts.length)) unrecognized.push(display.slice(0, 60));
      continue;
    }
    let value = formatted(key, el, descriptor);
    if (!value) {
      if (key !== "address2") failed.push(names[key] + " (missing in ReturnVault)");
      continue;
    }
    if (el instanceof HTMLSelectElement) {
      const option = chooseOption(el, key, value);
      if (option === null) {
        failed.push(names[key] + " (no matching option)");
        continue;
      }
      value = option;
    } else {
      if (el.maxLength > 0 && value.length > el.maxLength) {
        if (key === "phone") {
          const digits = value.replace(/\D/g, "");
          if (digits.length <= el.maxLength) value = digits;
        } else if (key === "state" && el.maxLength === 2) {
          const hit = Object.entries(states).find(([, full]) => simple(full) === simple(value));
          if (hit) value = hit[0];
        }
      }
      if (el.maxLength > 0 && value.length > el.maxLength) {
        failed.push(names[key] + " (too long for this field)");
        continue;
      }
    }
    const win = el.ownerDocument.defaultView || window;
    const proto = el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new win.Event("input", { bubbles: true }));
    el.dispatchEvent(new win.Event("change", { bubbles: true }));
    el.style.setProperty("outline", "2px solid #0f766e", "important");
    el.style.setProperty("background-color", "#e6f4f1", "important");
    el.setAttribute("data-returnvault-filled", key);
    const label = names[key] || key;
    if (!filled.includes(label)) filled.push(label);
    filledKeys.add(key);
  }

  const unused = Object.keys(p).filter((k) => {
    if (!p[k] || filledKeys.has(k)) return false;
    if (["purchaseMonth", "purchaseDay", "purchaseYear"].includes(k)) return false;
    if (k === "fullName") return false;
    if ((k === "firstName" || k === "lastName") && filledKeys.has("fullName")) return false;
    if (k === "purchaseDate" && filledKeys.has("purchaseMonth")) return false;
    return !failed.some((f) => f.startsWith(names[k] + " ("));
  }).map((k) => names[k]);

  overlay("Fill with ReturnVault", [
    ["Filled (" + filled.length + ")", filled.join(", ") || "No fields", "#0f766e"],
    ["Could not fill", Array.from(new Set(failed)).join(", ") || "Nothing", "#b45309"],
    ["Other empty fields", Array.from(new Set(unrecognized)).slice(0, 12).join(", "), "#47545c"],
    ["No matching field on page", unused.join(", "), "#47545c"],
  ]);
}

export function getBookmarklet(): string {
  const source = "void (" + returnVaultAutofill.toString().replace(/;\s*$/, "") + ")();";
  // javascript URLs are decoded by the browser; encoding avoids HTML issues.
  return "javascript:" + encodeURI(source).replace(/#/g, "%23");
}
