import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@aws-sdk/client-s3", () => {
  class Command {
    constructor(public input: Record<string, unknown>) {}
  }
  return {
    S3Client: class {
      async send(cmd: Command & { constructor: { name: string } }) {
        const key = String(cmd.input.Key);
        if (cmd.constructor.name === "PutObjectCommand") {
          store.set(key, String(cmd.input.Body));
          return {};
        }
        if (!store.has(key)) throw new Error("NotFound");
        const value = store.get(key)!;
        return { Body: { transformToString: async () => value } };
      }
    },
    GetObjectCommand: class GetObjectCommand extends Command {},
    PutObjectCommand: class PutObjectCommand extends Command {},
    DeleteObjectCommand: class DeleteObjectCommand extends Command {},
  };
});
vi.mock("../../amplify/functions/shared/images", () => ({
  loadReceiptImage: async (event: { arguments: { imagePath?: string } }) => {
    if (!event.arguments.imagePath?.startsWith("receipts/mine/")) {
      throw new Error("You do not have access to this receipt image.");
    }
    return { bytes: Buffer.from("image"), mimeType: "image/jpeg" };
  },
}));

import {
  EMPTY_PROFILE,
  buildPacket,
  curatedLink,
  encodePacket,
  normalizeLabel,
  officialUrl,
  parseProductLabel,
} from "./registration-packet";
import { handleRegistration } from "../../amplify/functions/extract-receipt/registration";
import { buildDemoItems } from "./sample-data";

const fetchMock = vi.fn();
function response(data: unknown, sources?: string[]) {
  return new Response(JSON.stringify({
    status: "completed",
    output: [
      ...(sources ? [{ type: "web_search_call", action: { type: "search", sources: sources.map((url) => ({ url })) } }] : []),
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(data) }] },
    ],
    usage: { input_tokens: 100, output_tokens: 20 },
  }), { status: 200 });
}
const call = (sourceType: string, payload: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  handleRegistration({ arguments: { sourceType, payload: JSON.stringify(payload), ...extra } });
const request = (i = 0) => JSON.parse(fetchMock.mock.calls[i][1].body);

const profile = {
  firstName: "Jamie", lastName: "Rivera", email: "jamie@example.com",
  contact: { ...EMPTY_PROFILE, phone: "201-555-0100", address1: "1 Test Street" },
};

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.stubEnv("OPENAI_MODEL", "gpt-6.2-sol");
  vi.stubEnv("OPENAI_WEB_SEARCH_MODEL", "");
  vi.stubEnv("OPENAI_FALLBACK_MODEL", "");
  vi.stubEnv("BEDROCK_FALLBACK_ENABLED", "false");
  vi.stubEnv("RECEIPT_VAULT_BUCKET_NAME", "test-bucket");
  fetchMock.mockReset();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("product labels and registration packets", () => {
  it("parses labeled OCR values", () => {
    const f = parseProductLabel([
      "SONY", "Model No.: WH-1000XM6", "S/N: 005G8K2241", "MFG Date: 2026-09", "UPC 123456789012",
    ].join(String.fromCharCode(10)), 91);
    expect(f.brand).toEqual({ value: "Sony", confidence: 0.91 });
    expect(f.modelNumber.value).toBe("WH-1000XM6");
    expect(f.serialNumber.value).toBe("005G8K2241");
    expect(f.manufactureDate.value).toBe("2026-09");
  });

  it("handles values on the next line and leaves missing values empty", () => {
    const f = parseProductLabel("Model:\nABC-123\nSerial Number\nXYZ9876");
    expect(f.modelNumber.value).toBe("ABC-123");
    expect(f.serialNumber.value).toBe("XYZ9876");
    const empty = parseProductLabel("Made in China\nUPC 123456789012\n5V 2A");
    for (const field of Object.values(empty)) expect(field).toEqual({ value: null, confidence: 0 });
  });

  it("removes placeholder AI values", () => {
    const f = normalizeLabel({
      brand: { value: "Anker", confidence: 0.95 },
      serialNumber: { value: "N/A", confidence: 0.8 },
    });
    expect(f.brand.value).toBe("Anker");
    expect(f.serialNumber).toEqual({ value: null, confidence: 0 });
  });

  it("builds a complete packet from receipt, label, and profile", () => {
    const item = buildDemoItems("2026-12-30")[0];
    const p = buildPacket(item, profile);
    expect(p).toMatchObject({
      firstName: "Jamie", lastName: "Rivera", email: "jamie@example.com",
      phone: "201-555-0100", address1: "1 Test Street",
      brand: "Demo Audio Co.", modelNumber: "H-100", serialNumber: "SN-H100-4471902",
      purchaseDate: item.purchaseDate, store: "Demo Electronics", price: "349.99",
      orderNumber: "DE-806944210",
    });
    expect(JSON.parse(encodePacket(p)).rv).toBe(1);
  });

  it("accepts only official HTTPS domains", () => {
    expect(curatedLink("Sony")?.registrationUrl).toBe("https://productregistration.sony.com/");
    expect(officialUrl("https://www.anker.com/register", "anker.com")).not.toBeNull();
    expect(officialUrl("https://anker.com.evil.test/register", "anker.com")).toBeNull();
    expect(officialUrl("http://anker.com/register", "anker.com")).toBeNull();
    expect(officialUrl("javascript:alert(1)", "anker.com")).toBeNull();
  });
});

describe("registration AI backend", () => {
  it("reads a label with low-reasoning Sol and returns each confidence", async () => {
    fetchMock.mockResolvedValue(response({
      brand: { value: "Sony", confidence: 0.98 },
      modelNumber: { value: "WH-1000XM6", confidence: 0.9 },
      serialNumber: { value: "5G8K2241", confidence: 0.8 },
      manufactureDate: { value: null, confidence: 0 },
    }));
    const r = await call("label", {}, { imagePath: "receipts/mine/a.jpg" });
    expect(request().model).toBe("gpt-6.2-sol");
    expect(request().reasoning.effort).toBe("low");
    expect(r).toMatchObject({
      fields: { serialNumber: { value: "5G8K2241", confidence: 0.8 }, manufactureDate: { value: null } },
      usage: { inputTokens: 100, outputTokens: 20 },
    });
  });

  it("drops a model number that is not in the source data", async () => {
    fetchMock.mockResolvedValue(response({
      brand: "Anker", productType: "Power bank", modelNumber: "INVENTED-1", officialDomain: "anker.com",
    }));
    const r = await call("prepare", { itemName: "Anker Prime Power Bank", category: "Electronics" });
    expect(r).toMatchObject({ brand: "Anker", productType: "Power bank", modelNumber: "", officialDomain: "anker.com" });
  });

  it("uses the curated table before searching", async () => {
    const r = await call("registration-link", { brand: "Samsung" });
    expect(r.origin).toBe("curated");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("restricts web search to the official domain and caches by brand", async () => {
    fetchMock.mockResolvedValue(response(
      { registrationUrl: "https://www.anker.com/warranty-registration", sourceUrl: "https://www.anker.com/warranty-registration" },
      ["https://www.anker.com/warranty-registration"]
    ));
    const first = await call("registration-link", { brand: "Anker", domain: "evil.example" });
    expect(first).toMatchObject({ origin: "web-search", registrationUrl: "https://www.anker.com/warranty-registration" });
    expect(request().tools[0]).toMatchObject({ type: "web_search", filters: { allowed_domains: ["anker.com"] } });
    expect(request().model).toBe("gpt-6-luna");
    expect(store.size).toBe(1);

    const second = await call("registration-link", { brand: "ANKER", domain: "other.com" });
    expect(second.cached).toBe(true);
    vi.resetModules();
    const fresh = await import("../../amplify/functions/extract-receipt/registration");
    const third = await fresh.handleRegistration({
      arguments: { sourceType: "registration-link", payload: JSON.stringify({ brand: "Anker" }) },
    });
    expect(third.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Shared links expire, so a mistake cannot stay forever.
    const saved = JSON.parse(Array.from(store.values())[0]);
    expect(saved.expires).toBeGreaterThan(Date.now());
    expect(saved.expires).toBeLessThan(Date.now() + 31 * 86_400_000);
  });

  it("never shares a link found on a website the user typed", async () => {
    const before = store.size;
    const reply = (site: string) => response(
      { registrationUrl: `https://${site}/register`, sourceUrl: `https://${site}/register` },
      [`https://${site}/register`]
    );
    fetchMock.mockResolvedValueOnce(reply("lookalike-site.com"));
    const attacker = await call("registration-link", { brand: "Zyxbrand", domain: "lookalike-site.com" });
    expect(attacker.registrationUrl).toBe("https://lookalike-site.com/register");
    expect(store.size).toBe(before);

    fetchMock.mockResolvedValueOnce(reply("zyxbrand.com"));
    const victim = await call("registration-link", { brand: "Zyxbrand", domain: "zyxbrand.com" });
    expect(victim.cached).toBeUndefined();
    expect(victim.registrationUrl).toBe("https://zyxbrand.com/register");
  });

  it("rejects registration URLs outside the official domain", async () => {
    fetchMock.mockResolvedValue(response(
      { registrationUrl: "https://evil.com/register", sourceUrl: "https://evil.com/register" },
      ["https://evil.com/register"]
    ));
    const r = await call("registration-link", { brand: "Dell" });
    expect(r).toMatchObject({ origin: "none", registrationUrl: null });
  });

  it("reviews multiple screenshots and fails when any field fails", async () => {
    fetchMock.mockResolvedValue(response({
      checks: [
        { field: "Email", status: "pass", expected: "jamie@example.com", observed: "jamie@example.com", note: "Matches" },
        { field: "Serial number", status: "fail", expected: "ABC1", observed: "ABC2", note: "Different serial" },
        { field: "Newsletter", status: "warn", expected: null, observed: "Checked", note: "Marketing opt-in is checked" },
      ],
    }));
    const p = buildPacket(buildDemoItems("2026-12-30")[0], profile);
    const r = await call("review", { packet: p }, { imagePaths: ["receipts/mine/a.jpg", "receipts/mine/b.jpg"] });
    expect(r.overall).toBe("fail");
    expect(request().input[0].content.filter((c: { type: string }) => c.type === "input_image")).toHaveLength(2);
    await expect(call("review", { packet: p }, { imagePaths: [] })).rejects.toThrow("between one and three");
    await expect(call("review", { packet: p }, { imagePaths: ["receipts/other/a.jpg"] })).rejects.toThrow("access");
  });
});
