import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";

const bedrockSend = vi.hoisted(() => vi.fn());
vi.mock("@aws-sdk/client-bedrock-runtime", () => ({
  BedrockRuntimeClient: class {
    send = bedrockSend;
  },
  ConverseCommand: class {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  },
}));

import { generateStructured, objectSchema } from "../../amplify/functions/shared/openai";
import { normalizeReceipt } from "../../amplify/functions/extract-receipt/handler";
import { handler as draftClaim } from "../../amplify/functions/draft-claim/handler";
import {
  authorizePath,
  parseReceiptPath,
  prepareImage,
} from "../../amplify/functions/shared/images";

const input = {
  name: "test",
  instructions: "Extract",
  text: "Receipt",
  schema: objectSchema({ value: { type: "string" } }),
  maxOutputTokens: 100,
};
const ok = (data: unknown) =>
  new Response(
    JSON.stringify({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(data) }] }],
      usage: { input_tokens: 10, output_tokens: 5 },
    }),
    { status: 200 }
  );

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.stubEnv("OPENAI_MODEL", "");
  vi.stubEnv("OPENAI_FALLBACK_MODEL", "");
  vi.stubEnv("BEDROCK_FALLBACK_ENABLED", "false");
  vi.stubEnv("BEDROCK_MODEL_ID", "");
  fetchMock.mockReset();
  bedrockSend.mockReset();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("OpenAI backend", () => {
  it("uses gpt-6.2-sol and strict structured output with image input", async () => {
    fetchMock.mockResolvedValue(ok({ value: "yes" }));
    const result = await generateStructured(
      { ...input, image: { bytes: Buffer.from("image"), mimeType: "image/jpeg" } },
      (d) => d
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(result.engine).toBe("openai");
    expect(body.model).toBe("gpt-6.2-sol");
    expect(body.reasoning).toEqual({ effort: "low" });
    expect(body.input[0].content[1].detail).toBe("auto");
    expect(body.store).toBe(false);
    expect(body.text.format).toMatchObject({ type: "json_schema", strict: true });
    expect(body.input[0].content[1].type).toBe("input_image");
  });

  it("honors OPENAI_MODEL", async () => {
    fetchMock.mockResolvedValue(ok({ value: "yes" }));
    vi.stubEnv("OPENAI_MODEL", "gpt-6.3-astra");
    await generateStructured(input, (d) => d);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).model).toBe("gpt-6.3-astra");
  });

  it("switches models only when image or structured output is unsupported", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "Image input is not supported by this model." } }), { status: 400 })
      )
      .mockResolvedValueOnce(ok({ value: "yes" }));
    const result = await generateStructured(input, (d) => d);
    expect(result.model).toBe("gpt-6.1-terra");
  });

  it("does not call Bedrock unless fallback is enabled", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }));
    vi.stubEnv("BEDROCK_MODEL_ID", "us.amazon.nova-lite-v1:0");
    await expect(generateStructured(input, (d) => d)).rejects.toThrow("unavailable");
    expect(bedrockSend).not.toHaveBeenCalled();
  });

  it("uses configured Bedrock fallback after OpenAI fails", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }));
    vi.stubEnv("BEDROCK_MODEL_ID", "us.amazon.nova-lite-v1:0");
    vi.stubEnv("BEDROCK_FALLBACK_ENABLED", "true");
    bedrockSend.mockResolvedValue({
      output: { message: { content: [{ text: '{"value":"fallback"}' }] } },
    });
    const result = await generateStructured(input, (d) => d);
    expect(result).toMatchObject({ engine: "bedrock", data: { value: "fallback" } });
  });

  it("returns null for unknown receipt fields and flags them for review", () => {
    const result = normalizeReceipt({
      storeName: "Target",
      purchaseDate: "2026-02-31",
      orderNumber: null,
      items: [{ itemName: "Cable", price: null, quantity: null, serialNumber: null }],
      subtotal: null,
      tax: null,
      total: null,
      lowConfidenceFields: [],
    });
    expect(result.purchaseDate).toBeNull();
    expect(result.orderNumber).toBeNull();
    expect(result.total).toBeNull();
    expect((result.items as Record<string, unknown>[])[0]).toMatchObject({
      price: null,
      quantity: null,
      serialNumber: null,
      lowConfidence: true,
    });
    expect(result.lowConfidenceFields).toEqual(
      expect.arrayContaining(["purchaseDate", "orderNumber", "items", "total"])
    );
  });

  it("drafts a claim letter through OpenAI", async () => {
    fetchMock.mockResolvedValue(ok({ subject: "Warranty claim", body: "Please repair my headphones." }));
    const result = await draftClaim({
      arguments: {
        claimType: "warranty",
        storeName: "Best Buy",
        itemName: "Sony headphones",
        serialNumber: "SN123",
        price: 100,
        purchaseDate: "2026-12-20",
      },
    });
    expect(result).toMatchObject({ engine: "openai", subject: "Warranty claim" });
    expect(fetchMock.mock.calls[0][1].body).toContain("SN123");
  });
});

describe("receipt image handling", () => {
  it("downscales large images and preserves small ones", () => {
    const large = new PNG({ width: 2400, height: 1200 });
    large.data.fill(255);
    const resized = prepareImage(PNG.sync.write(large));
    expect(resized.mimeType).toBe("image/jpeg");
    const decoded = jpeg.decode(resized.bytes);
    expect(decoded.width).toBe(1500);
    expect(decoded.height).toBe(750);

    const small = new PNG({ width: 20, height: 20 });
    const bytes = PNG.sync.write(small);
    expect(prepareImage(bytes).bytes).toBe(bytes);
    expect(() => prepareImage(Buffer.from("not an image"))).toThrow("Unsupported");
  });

  it("rejects invalid paths and images owned by another user", async () => {
    const path = "receipts/us-east-1:owner/receipt.jpg";
    expect(parseReceiptPath(path).identityId).toBe("us-east-1:owner");
    expect(() => parseReceiptPath("receipts/us-east-1:owner/../x")).toThrow();
    expect(() => parseReceiptPath("other/file.jpg")).toThrow();
    await expect(
      authorizePath(
        { typeName: "Query", identity: { cognitoIdentityId: "us-east-1:other" }, arguments: {} },
        path
      )
    ).rejects.toThrow("access");
    await expect(
      authorizePath({ typeName: "Query", identity: null, arguments: {} }, path)
    ).rejects.toThrow();
    await expect(
      authorizePath(
        { typeName: "Query", identity: { cognitoIdentityId: "us-east-1:owner" }, arguments: {} },
        path
      )
    ).resolves.toBeUndefined();
  });
});
