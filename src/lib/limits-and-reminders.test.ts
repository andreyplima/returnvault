import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countUsage } from "../../amplify/functions/shared/usage";
import { normalizeReceipt } from "../../amplify/functions/extract-receipt/handler";
import { runReminderHandler } from "../../amplify/functions/send-reminders/handler";
import { sendRequestedReminder } from "../../amplify/functions/send-reminder-email/handler";
import { getBookmarklet } from "./bookmarklet";
import {
  REMINDER_TIME_ZONE,
  dueLeadDay,
  dueRegistrationStep,
  easternDate,
} from "./reminder-rules";
import { suggestRegistrationForNewItem } from "./registration";
import { parseOrderEmailLocally } from "./extractor";
import { parseReceiptText } from "./receipt-ocr-parser";
import { findPrintedReturnDays, matchRetailerPolicy } from "./retailers";

type Input = {
  TableName?: string;
  Key?: Record<string, { S: string }>;
  Item?: Record<string, { S?: string }>;
  ConditionExpression?: string;
  ExpressionAttributeValues?: Record<string, { N?: string; S?: string; L?: { S: string }[] }>;
};
const conditionFailed = () =>
  Object.assign(new Error("condition"), { name: "ConditionalCheckFailedException" });

/** Small in-memory DynamoDB that enforces the conditions the code relies on. */
function fakeDb(item: Record<string, unknown> = {}) {
  const counters = new Map<string, number>();
  const logs = new Set<string>();
  const row: Record<string, unknown> = {
    id: { S: "item-1" },
    owner: { S: "user-1" },
    itemName: { S: "Camera Lens" },
    storeName: { S: "Demo Electronics" },
    price: { N: "250" },
    status: { S: "ACTIVE" },
    ...item,
  };
  return {
    counters,
    logs,
    async send(cmd: { constructor: { name: string }; input: Input }) {
      const { input } = cmd;
      if (input.TableName === "Usage") {
        const key = input.Key!.pk.S;
        const n = counters.get(key) ?? 0;
        if (n >= Number(input.ExpressionAttributeValues![":limit"].N)) throw conditionFailed();
        counters.set(key, n + 1);
        return {};
      }
      switch (cmd.constructor.name) {
        case "PutItemCommand": {
          const id = input.Item!.id.S!;
          if (logs.has(id)) throw conditionFailed();
          logs.add(id);
          return {};
        }
        case "DeleteItemCommand":
          logs.delete(input.Key!.id.S);
          return {};
        case "UpdateItemCommand":
          row.reminderSentDates = { L: input.ExpressionAttributeValues![":dates"].L };
          return {};
        default:
          return { Items: input.TableName === "Items" ? [row] : [] };
      }
    },
  };
}

beforeEach(() => {
  vi.stubEnv("USAGE_TABLE_NAME", "Usage");
  vi.stubEnv("TRACKED_ITEM_TABLE_NAME", "Items");
  vi.stubEnv("REMINDER_PREF_TABLE_NAME", "Prefs");
  vi.stubEnv("REMINDER_LOG_TABLE_NAME", "Logs");
  vi.stubEnv("USER_POOL_ID", "pool");
  vi.stubEnv("SES_FROM_EMAIL", "sender@example.com");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("daily limits", () => {
  it("stops one person at their limit without blocking others", async () => {
    vi.stubEnv("USAGE_LIMIT_AI_USER", "2");
    const db = fakeDb();
    await countUsage("a", "ai", db as never);
    await countUsage("a", "ai", db as never);
    await expect(countUsage("a", "ai", db as never)).rejects.toThrow(/Daily limit reached: 2/);
    await expect(countUsage("b", "ai", db as never)).resolves.toBeUndefined();
  });

  it("stops everyone at the app-wide limit, and starts again the next Eastern day", async () => {
    vi.stubEnv("USAGE_LIMIT_AI_APP", "2");
    const db = fakeDb();
    const day1 = new Date("2027-01-20T18:00:00Z");
    await countUsage("a", "ai", db as never, day1);
    await countUsage("b", "ai", db as never, day1);
    await expect(countUsage("c", "ai", db as never, day1)).rejects.toThrow(/all ReturnVault users/);
    await expect(
      countUsage("c", "ai", db as never, new Date("2027-01-21T18:00:00Z"))
    ).resolves.toBeUndefined();
  });

  it("blocks the paid call when counting fails or is not set up", async () => {
    const broken = { async send() { throw new Error("down"); } };
    await expect(countUsage("a", "ai", broken as never)).rejects.toThrow(/Could not check/);
    vi.stubEnv("USAGE_TABLE_NAME", "");
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "extract-receipt");
    await expect(countUsage("a", "ai", fakeDb() as never)).rejects.toThrow(/not set up/);
  });
});

describe("reminder timing", () => {
  it("uses the US Eastern calendar day", () => {
    expect(easternDate(new Date("2027-01-15T03:30:00Z"))).toBe("2027-01-14");
    expect(easternDate(new Date("2027-07-15T03:30:00Z"))).toBe("2027-07-14");
    expect(easternDate(new Date("2027-07-15T04:30:00Z"))).toBe("2027-07-15");
  });

  it("starts the scheduled run in the same time zone the reminders use", () => {
    const file = readFileSync("amplify/functions/send-reminders/resource.ts", "utf8");
    expect(file).toContain(`const timezone = "${REMINDER_TIME_ZONE}";`);
  });

  it("keeps a step due until the next one", () => {
    expect(dueLeadDay(8, [7, 3, 1])).toBeNull();
    expect(dueLeadDay(5, [7, 3, 1])).toBe(7);
    expect(dueLeadDay(0, [7, 3, 1])).toBe(1);
    expect(dueLeadDay(-1, [7, 3, 1])).toBeNull();
    expect([2, 3, 9, 10, 30, 31].map(dueRegistrationStep)).toEqual([null, 1, 1, 2, 4, null]);
  });

  const sweep = (db: ReturnType<typeof fakeDb>, date: string, send = vi.fn(async () => ({}))) =>
    runReminderHandler(
      { referenceDate: date },
      {
        ddb: db as never,
        ses: { send } as never,
        cognito: {
          async send() {
            return {
              UserAttributes: [
                { Name: "email", Value: "a@example.com" },
                { Name: "email_verified", Value: "true" },
              ],
            };
          },
        } as never,
      }
    );

  it("catches up after a missed day and never sends the same step twice", async () => {
    const db = fakeDb({ returnDeadline: { S: "2027-01-10" } });
    expect((await sweep(db, "2027-01-02")).sentCount).toBe(0);
    // January 3 (7 days left) was missed.
    expect((await sweep(db, "2027-01-04")).sentCount).toBe(1);
    expect((await sweep(db, "2027-01-04")).sentCount).toBe(0);
    expect((await sweep(db, "2027-01-05")).sentCount).toBe(0);
    expect((await sweep(db, "2027-01-07")).sentCount).toBe(1);
  });

  it("tries again after a failed email", async () => {
    const db = fakeDb({ returnDeadline: { S: "2027-01-10" } });
    const failing = vi.fn(async () => { throw new Error("SES down"); });
    expect((await sweep(db, "2027-01-03", failing as never)).sentCount).toBe(0);
    expect((await sweep(db, "2027-01-03")).sentCount).toBe(1);
  });

  it("does not repeat a reminder recorded by the earlier version", async () => {
    const db = fakeDb({
      returnDeadline: { S: "2027-01-10" },
      reminderSentDates: { L: [{ S: "return:2027-01-10:2027-01-03" }] },
    });
    expect((await sweep(db, "2027-01-04")).sentCount).toBe(0);
    expect((await sweep(db, "2027-01-07")).sentCount).toBe(1);
  });

  it("reminds about registration when a brand page is known, even if not marked needed", async () => {
    const db = fakeDb({
      purchaseDate: { S: "2027-01-01" },
      registrationNeeded: { S: "unknown" },
      registrationUrl: { S: "https://brand.example/register" },
    });
    expect((await sweep(db, "2027-01-04")).sentCount).toBe(1);
    expect((await sweep(db, "2027-01-05")).sentCount).toBe(0);
    expect((await sweep(db, "2027-01-11")).sentCount).toBe(1);
  });

  it("limits emails sent on request and keeps text on one line", async () => {
    vi.stubEnv("USAGE_LIMIT_EMAIL_USER", "1");
    const db = fakeDb();
    const send = vi.fn(async () => ({ MessageId: "m" }));
    const request = () =>
      sendRequestedReminder(
        {
          arguments: {
            kind: "return", itemName: "Lens\nInjected: x", storeName: "Shop", price: 10,
            returnDeadline: "2027-01-10", daysLeft: 3,
          },
          identity: { sub: "user-1", claims: { email: "a@example.com", email_verified: true } },
        },
        { ddb: db as never, ses: { send } as never }
      );
    expect((await request()).subject).not.toContain("\n");
    await expect(request()).rejects.toThrow(/Daily limit reached/);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends and records nothing while no sender is set", async () => {
    vi.stubEnv("SES_FROM_EMAIL", "");
    const ddb = { send: vi.fn() };
    const send = vi.fn();
    const clients = { ddb: ddb as never, ses: { send } as never };
    expect(await runReminderHandler({}, clients)).toMatchObject({ status: "paused", sentCount: 0 });
    await expect(
      sendRequestedReminder(
        {
          arguments: {
            itemName: "Lens", storeName: "Shop", price: 10,
            returnDeadline: "2027-01-10", daysLeft: 3,
          },
        },
        clients
      )
    ).rejects.toThrow(/Email reminders are off/);
    expect(send).not.toHaveBeenCalled();
    expect(ddb.send).not.toHaveBeenCalled();
  });
});

describe("correct data", () => {
  it("matches stores and brands on whole words only", () => {
    expect(matchRetailerPolicy("Harbor Freight Tools")?.canonicalName ?? "").not.toMatch(/REI/);
    expect(matchRetailerPolicy("Applebee's")).toBeNull();
    expect(matchRetailerPolicy("REI Co-op")?.canonicalName).toMatch(/REI/);
    expect(matchRetailerPolicy("bestbuy.com")?.canonicalName).toBe("Best Buy");
    expect(suggestRegistrationForNewItem("Instant coffee", "").registrationUrl).toBeNull();
  });

  it("uses the return window printed on the receipt, and only a clear one", () => {
    const cases: [string, number | null][] = [
      ["RETURN POLICY: 90 DAYS STANDARD", 90],
      ["RETURN POLICY\n15 DAYS FROM PURCHASE DATE", 15],
      ["Returns accepted within 30 days.", 30],
      ["45-day returns on all items", 45],
      ["Free returns within 30 days of delivery", 30],
      ["Delivered in 2 days. Return it within 28 days of delivery.", 28],
      ["You may return items within 60 days. Refunds are issued in 5 days.", 60],
      ["1 YEAR WARRANTY\n90 DAY WARRANTY\nRETURNS WITHIN 14 DAYS", 14],
      ["Your return is processed in 10 business days.", null],
      ["Refunds for returns take 7 to 10 days", null],
      ["Returns: 30 days. Electronics returns: 15 days.", null],
      ["Ships in 3 days. Order total $30.00", null],
      ["Thank you for shopping", null],
    ];
    for (const [text, days] of cases) expect([text, findPrintedReturnDays(text)]).toEqual([text, days]);
  });

  it("prefers the printed return window in every reader and labels estimates", () => {
    const base = {
      storeName: "Target", purchaseDate: "2027-01-02", orderNumber: "1",
      items: [{ itemName: "Lamp", price: 10, quantity: 1 }], total: 10,
    };
    expect(normalizeReceipt({ ...base, returnWindowDays: 45 })).toMatchObject({
      suggestedReturnDays: 45,
      returnPolicyReason: expect.stringContaining("Your receipt states a 45-day"),
    });
    for (const bad of [null, 0, -3, 5000, 2.5, "45"]) {
      const receipt = normalizeReceipt({ ...base, returnWindowDays: bad });
      expect(receipt.suggestedReturnDays).toBe(90);
      expect(receipt.returnPolicyReason).toMatch(/^Estimate: /);
    }
    const text = "Demo Online Store\nOrder #DOS-1001\nOrder date: December 28, 2026\nWireless Mouse M-10  $29.99\nReturns accepted within 21 days.";
    expect(parseOrderEmailLocally(text).suggestedReturnDays).toBe(21);
    expect(parseReceiptText(text).suggestedReturnDays).toBe(21);
  });

  it("never saves a model number as the serial number", () => {
    const receipt = normalizeReceipt({
      storeName: "Shop", purchaseDate: "2027-01-02", orderNumber: "1",
      items: [{ itemName: "TV", price: 10, quantity: 1, serialNumber: null, modelNumber: "TV-55" }],
      subtotal: 10, tax: 0, total: 10, lowConfidenceFields: [],
    });
    expect((receipt.items as Record<string, unknown>[])[0]).toMatchObject({
      serialNumber: null, modelNumber: "TV-55",
    });
  });

  it("keeps personal details out of the page address", () => {
    expect(decodeURIComponent(getBookmarklet())).not.toContain("location.hash");
  });
});
