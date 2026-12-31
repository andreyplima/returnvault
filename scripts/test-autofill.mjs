// Runs the Fill with ReturnVault bookmarklet against local mock registration forms.
// Usage: npm run test:autofill [-- --real]
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

function loadPlaywright() {
  for (const c of [process.env.PLAYWRIGHT_PATH, "playwright", "playwright-core"].filter(Boolean)) {
    try { return require(c); } catch { /* try next */ }
  }
  throw new Error("Install Playwright: npm install --no-save playwright-core, or set PLAYWRIGHT_PATH.");
}

const compiled = new Map();
function loadTs(file) {
  if (compiled.has(file)) return compiled.get(file).exports;
  const mod = { exports: {} };
  compiled.set(file, mod);
  const out = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const localRequire = (id) => id.startsWith(".")
    ? loadTs(path.resolve(path.dirname(file), id + ".ts"))
    : require(id);
  new Function("require", "module", "exports", out)(localRequire, mod, mod.exports);
  return mod.exports;
}

const { getBookmarklet } = loadTs(path.join(root, "src/lib/bookmarklet.ts"));
const { encodePacket, packetFragment, normalizePacket } = loadTs(path.join(root, "src/lib/registration-packet.ts"));
const source = decodeURIComponent(getBookmarklet().slice("javascript:".length));

const packet = normalizePacket({
  firstName: "Zoë", lastName: "Rivera", email: "zoe.rivera@example.com",
  phone: "201-555-0142", address1: "100 Example Avenue", address2: "Apt 2B",
  city: "Newark", state: "NJ", postalCode: "07102", country: "United States",
  brand: "Sony", productName: "Sony WH-1000XM6 Wireless Headphones",
  productType: "Wireless headphones", modelNumber: "WH-1000XM6",
  serialNumber: "5G8K2241", manufactureDate: "", purchaseDate: "2026-12-17",
  store: "Best Buy", price: "399.99", orderNumber: "BBY01-123456",
});

const fixtureDir = path.join(root, "scripts/fixtures/registration");
const routes = {
  "/standard": "standard.html",
  "/separate": "separate.html",
  "/attributes": "attributes.html",
};
const server = http.createServer((req, res) => {
  const file = routes[new URL(req.url, "http://localhost").pathname];
  res.writeHead(file ? 200 : 404, { "Content-Type": "text/html; charset=utf-8" });
  res.end(file ? fs.readFileSync(path.join(fixtureDir, file)) : "Not found");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;

const { chromium } = loadPlaywright();
const executablePath = process.env.CHROME_PATH ||
  (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined);
const browser = await chromium.launch({ executablePath, headless: true });

async function run(p) {
  await p.evaluate((code) => { new Function(code)(); }, source);
  await p.waitForSelector("#returnvault-autofill-summary", { timeout: 10000 });
  return p.locator("#returnvault-autofill-summary").innerText();
}
async function check(p, expected, selector) {
  const actual = {};
  for (const key of Object.keys(expected)) actual[key] = await p.locator(selector(key)).inputValue();
  assert.deepEqual(actual, expected);
}
const byId = (id) => "#" + id;

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const p = await context.newPage();

  await p.goto(base + "/standard");
  await p.evaluate((text) => navigator.clipboard.writeText(text), encodePacket(packet));
  let summary = await run(p);
  await check(p, {
    firstName: "Zoë", lastName: "Rivera", email: packet.email, emailConfirm: packet.email,
    phone: packet.phone, address1: packet.address1, address2: packet.address2,
    city: "Newark", state: "NJ", zip: "07102", country: "US",
    modelNumber: "WH-1000XM6", serialNumber: "5G8K2241", purchaseDate: "2026-12-17",
    retailer: "bby", category: "hp", manufacturingDate: "", password: "", q: "",
  }, (name) => '[name="' + name + '"]');
  assert.equal(await p.locator('[name="newsletter"]').isChecked(), false);
  assert.equal(await p.locator('[name="serialNumber"]').getAttribute("data-returnvault-filled"), "serialNumber");
  assert.match(summary, /Manufacture date \(missing in ReturnVault\)/);
  assert.match(summary, /did not submit/);
  console.log("PASS standard form, clipboard");

  await p.goto(packetFragment(base + "/separate", packet));
  await p.evaluate(() => navigator.clipboard.writeText("unrelated"));
  summary = await run(p);
  await check(p, {
    f1: "5G8K2241", f2: "WH-1000XM6", f3: "Zoë Rivera", f4: packet.email,
    f5: "17", f6: "12", f7: "2026", f8: "", f9: "BBY01-123456", f10: "", f11: "",
  }, byId);
  assert.match(summary, /Store \(no matching option\)/);
  assert.match(summary, /How did you hear about us/);
  assert.equal(new URL(p.url()).hash, "");
  assert.equal(await p.locator("#dup-date").nth(0).inputValue(), "");
  assert.equal(await p.locator('[data-check="purchase"]').inputValue(), "12/17/2026");
  assert.equal(await p.locator("#place-of-purchase-search").inputValue(), "Best Buy");
  console.log("PASS separate date fields, URL fragment");

  await p.goto(base + "/attributes");
  await p.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { readText: async () => { throw new DOMException("Blocked", "NotAllowedError"); } },
    });
  });
  let prompted = false;
  p.once("dialog", async (d) => { prompted = true; await d.accept(encodePacket(packet)); });
  summary = await run(p);
  await check(p, {
    a: "Zoë", b: "Rivera", c: packet.email, d: "07102", e: "5G8K2241",
    f: "WH-1000XM6", g: "17/12/2026", h: "Best Buy", i: "399.99",
    j: "BBY01-123456", k: "Sony", l: "", m: "hidden-original", n: "5G8K2241",
    shadowPhone: packet.phone,
  }, byId);
  assert.equal(prompted, true);
  assert.equal(await p.evaluate(() => window.changed.e), "5G8K2241");
  console.log("PASS attribute-based form and blocked-clipboard prompt");

  for (const route of Object.keys(routes)) {
    await p.goto(base + route);
    await p.evaluate((text) => navigator.clipboard.writeText(text), encodePacket(packet));
    await run(p);
    assert.equal(await p.evaluate(() => window.submissions), 0, "must not submit " + route);
  }
  console.log("PASS no form was submitted");

  if (process.argv.includes("--real")) {
    const real = process.env.REAL_REGISTRATION_URL || "https://www.lg.com/us/support/product-registration";
    const rp = await browser.newPage({ viewport: { width: 1365, height: 1000 } });
    try {
      let blocked = 0;
      await rp.goto(real, { waitUntil: "domcontentloaded", timeout: 30000 });
      await rp.waitForTimeout(3000);
      // Block write requests after loading; this test never submits the form.
      await rp.route("**/*", async (route) => {
        if (!["GET", "HEAD", "OPTIONS"].includes(route.request().method())) {
          blocked++;
          await route.abort();
        } else await route.continue();
      });
      await rp.evaluate((text) => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true, value: { readText: async () => text },
        });
      }, encodePacket(packet));
      rp.on("dialog", (d) => d.dismiss());
      summary = await run(rp);
      const fields = await rp.evaluate(() => Array.from(document.querySelectorAll("input,select,textarea"))
        .filter((e) => e.getClientRects().length && !["hidden", "submit"].includes(e.type))
        .map((e) => ({
          name: e.getAttribute("name"), id: e.id, type: e.getAttribute("type"),
          label: (e.labels?.[0]?.textContent || e.getAttribute("aria-label") || e.getAttribute("placeholder") || "").trim().slice(0, 80),
          filled: e.getAttribute("data-returnvault-filled"),
        })));
      console.log("REAL", rp.url(), await rp.title());
      console.log(summary);
      console.log(JSON.stringify(fields));
      console.log("Blocked write requests after loading:", blocked);
      if (process.env.REAL_SCREENSHOT) await rp.screenshot({ path: process.env.REAL_SCREENSHOT });
    } catch (err) {
      console.log("REAL page test did not complete:", err instanceof Error ? err.message : String(err));
    } finally {
      await rp.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
