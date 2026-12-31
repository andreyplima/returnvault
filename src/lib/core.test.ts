import { describe, expect, it } from "vitest";
import {
  buildReminderEmailText,
  runReminderHandler,
} from "../../amplify/functions/send-reminders/handler";
import { sendRequestedReminder } from "../../amplify/functions/send-reminder-email/handler";
import { composeClaimLetterLocally } from "./claim-writer";
import { refreshOutdatedSamples, resetDemoSamplesOnly, saveLocalItems } from "./data-adapter";
import {
  addDays,
  addMonths,
  computeMetrics,
  filterItems,
  getReturnCountdown,
  getUpcomingReminders,
  getWarrantyStatus,
  todayIso,
} from "./dates";
import {
  parseOrderEmailLocally,
  parseReceiptPhotoLocally,
} from "./extractor";
import {
  buildDemoItems,
  DEFAULT_REMINDER_PREFS,
  parseLeadDaysEnv,
  SAMPLE_ORDER_EMAIL,
  SAMPLE_RECEIPT_PHOTO_NAME,
} from "./sample-data";

describe("ReturnVault deterministic date and ledger math", () => {
  const REF_DATE = "2026-12-30";

  it("clamps month-end warranty calculations accurately", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-30", 24)).toBe("2028-12-30");
    expect(addMonths("2026-12-30", 0)).toBeNull();
    expect(addDays("2026-12-30", 15)).toBe("2027-01-14");
  });

  it("computes exact still-returnable totals and urgency buckets from demo data", () => {
    const items = buildDemoItems(REF_DATE);
    const metrics = computeMetrics(items, REF_DATE);

    expect(metrics.totalReturnableAmount).toBe(1677.94);
    expect(metrics.returnableCount).toBe(4);
    expect(metrics.closingSoonCount).toBe(2);
    expect(metrics.closingSoonAmount).toBe(778.99);
    expect(metrics.activeWarrantyCount).toBe(5);
    expect(metrics.vaultedReceiptsCount).toBe(6);
  });

  it("classifies countdown urgency tiers cleanly", () => {
    const items = buildDemoItems(REF_DATE);
    expect(getReturnCountdown(items[0], REF_DATE)).toMatchObject({
      isOpen: true,
      daysLeft: 2,
      urgency: "critical",
    });
    expect(getReturnCountdown(items[1], REF_DATE)).toMatchObject({
      isOpen: true,
      daysLeft: 5,
      urgency: "urgent",
    });
    expect(getReturnCountdown(items[2], REF_DATE)).toMatchObject({
      isOpen: true,
      daysLeft: 16,
      urgency: "safe",
    });
    expect(getReturnCountdown(items[4], REF_DATE)).toMatchObject({
      isOpen: false,
      urgency: "closed",
    });
    expect(getWarrantyStatus(items[4], REF_DATE).active).toBe(true);
    expect(getReturnCountdown(items[5], REF_DATE).label).toBe("Returned");
  });

  it("filters and sorts urgent items first", () => {
    const items = buildDemoItems(REF_DATE);
    const urgent = filterItems(items, "urgent", "", REF_DATE);
    expect(urgent.map((i) => i.id)).toEqual([
      "demo-headphones",
      "demo-watch",
    ]);

    const search = filterItems(items, "all", "warehouse", REF_DATE);
    expect(search).toHaveLength(1);
    expect(search[0].storeName).toBe("Demo Warehouse Club");
  });

  it("respects individual lead-day buckets, empty selection, and REMINDER_DEFAULT_LEAD_DAYS", () => {
    const items = buildDemoItems(REF_DATE);
    // Assert on return reminders only: demo data also carries warranty
    // registration reminders (headphones due in 3 days, drill weekly).
    const reminders = getUpcomingReminders(
      items,
      DEFAULT_REMINDER_PREFS,
      REF_DATE
    ).filter((r) => r.kind === "return");
    expect(reminders).toHaveLength(2);
    expect(reminders[0].daysLeft).toBe(2);
    expect(reminders[1].daysLeft).toBe(5);

    // Deselecting 3d bucket ([7, 1]) drops the 2-day item while keeping the 5-day item
    const withoutThreeDay = getUpcomingReminders(
      items,
      { ...DEFAULT_REMINDER_PREFS, leadDays: [7, 1] },
      REF_DATE
    );
    expect(
      withoutThreeDay.filter((r) => r.kind === "return").map((r) => r.daysLeft)
    ).toEqual([5]);

    // Deselecting every day ([]) produces zero return reminders
    const noneSelected = getUpcomingReminders(
      items,
      { ...DEFAULT_REMINDER_PREFS, leadDays: [] },
      REF_DATE
    );
    expect(noneSelected.filter((r) => r.kind === "return")).toHaveLength(0);

    expect(parseLeadDaysEnv("14, 5, 1")).toEqual([14, 5, 1]);
  });
});

describe("Receipt extraction, storage safety, claim letters, and scheduled SES reminders", () => {
  it("parses Amazon order emails containing Apple products as Amazon and never invents missing prices", () => {
    const extracted = parseOrderEmailLocally(SAMPLE_ORDER_EMAIL);
    expect(extracted.storeName).toBe("Demo Online Store");
    expect(extracted.purchaseDate).toBe(addDays(todayIso(), -3));
    expect(extracted.items[1]).toMatchObject({
      itemName: "240W Braided USB-C Charging Cable",
      price: 18.99,
      quantity: 2,
    });

    const amazonWithAppleItem = `From: Amazon.com <order-update@amazon.com>
Subject: Your Amazon.com order #114-2222222-3333333

Items Ordered:
- Apple AirTag 4-Pack $79.99`;
    const parsedAppleOnAmazon = parseOrderEmailLocally(amazonWithAppleItem);
    expect(parsedAppleOnAmazon.storeName).toBe("Amazon");
    expect(parsedAppleOnAmazon.items[0].price).toBe(79.99);

    const instaEmail = `From: Amazon.com <order-update@amazon.com>
Subject: Order confirmation
Items Ordered:
- Insta360 X4 Action Camera $349.99`;
    const parsedInsta = parseOrderEmailLocally(instaEmail);
    expect(parsedInsta.orderNumber).toBe("");
    expect(parsedInsta.items[0].itemName).toBe("Insta360 X4 Action Camera");
    expect(parsedInsta.items[0].quantity).toBe(1);
    expect(parsedInsta.items[0].price).toBe(349.99);

    const noPriceEmail = `From: Target <orders@target.com>
Subject: Order #TGT-123456 confirmed
Your pickup order is ready.`;
    const parsedNoPrice = parseOrderEmailLocally(noPriceEmail);
    expect(parsedNoPrice.items[0].price).toBe(0);
    expect(parsedNoPrice.confidenceNote).toContain("No item price detected");
    // An email without a date must not be saved as bought today.
    expect(parsedNoPrice.purchaseDate).toBe("");
    expect(parsedNoPrice.lowConfidenceFields).toContain("purchaseDate");
  });

  it("does not substitute sample purchases for user-uploaded filenames", () => {
    const demoExtract = parseReceiptPhotoLocally(SAMPLE_RECEIPT_PHOTO_NAME, true);
    expect(demoExtract.storeName).toBe("Demo Corner Market");
    expect(demoExtract.items).toHaveLength(2);

    const realUserUpload = parseReceiptPhotoLocally("target-groceries.jpg", false);
    expect(realUserUpload.items).toHaveLength(1);
    expect(realUserUpload.items[0].price).toBe(0);
    expect(realUserUpload.items[0].itemName).toBe("");
  });

  it("includes quantity totals and avoids inventing defects in claim letters", () => {
    const [headphones] = buildDemoItems("2026-12-30");
    const multiCable = {
      ...headphones,
      itemName: "USB-C Cable",
      price: 18.99,
      quantity: 2,
    };
    const letter = composeClaimLetterLocally({
      item: multiCable,
      claimType: "warranty",
      issueDescription: "",
      customerName: "Jordan Demo",
    });
    expect(letter.body).toContain("2 × $18.99 ($37.98 total)");
    expect(letter.body).not.toContain("functional defect");
  });

  it("surfaces storage quota failures honestly and preserves user receipts on demo reset", () => {
    const fullStorage = {
      setItem() {
        throw new Error("QuotaExceededError");
      },
    };
    const failed = saveLocalItems(buildDemoItems("2026-12-30"), fullStorage);
    expect(failed.ok).toBe(false);

    const mem = new Map<string, string>();
    const okStorage = {
      setItem(k: string, v: string) {
        mem.set(k, v);
      },
    };
    const userItem = {
      ...buildDemoItems("2026-12-30")[0],
      id: "user-custom-1",
      itemName: "Custom User Blender",
    };
    const resetRes = resetDemoSamplesOnly([userItem], okStorage);
    expect(resetRes.ok).toBe(true);
    expect(resetRes.items.some((i) => i.id === "user-custom-1")).toBe(true);
    expect(resetRes.items.filter((i) => i.id.startsWith("demo-"))).toHaveLength(6);

    // Samples from an earlier version are swapped; the person's own item stays.
    const old = { ...userItem, id: "demo-old-sample" };
    const refreshed = refreshOutdatedSamples([userItem, old]);
    expect(refreshed[0].id).toBe("user-custom-1");
    expect(refreshed).toHaveLength(7);
    expect(refreshed.some((i) => i.id === "demo-old-sample")).toBe(false);
    expect(refreshOutdatedSamples([userItem])).toEqual([userItem]);
  });

  it("distinguishes warranty vs return reminder wording and executes scheduled SES sweep", async () => {
    const warrantyMail = buildReminderEmailText({
      kind: "warranty",
      itemName: "LG Monitor",
      storeName: "Costco",
      price: 379.99,
      deadlineDate: "2026-12-31",
      daysLeft: 1,
      appUrl: "http://localhost:3000",
    });
    expect(warrantyMail.subject).toContain("Warranty expires in 1 day");
    expect(warrantyMail.textBody).not.toContain("left to return");

    process.env.TRACKED_ITEM_TABLE_NAME = "TrackedItem-test";
    process.env.SES_FROM_EMAIL = "sender@example.com";
    process.env.REMINDER_PREF_TABLE_NAME = "ReminderPref-test";
    process.env.REMINDER_LOG_TABLE_NAME = "ReminderLog-test";
    process.env.USER_POOL_ID = "us-east-1_TestPool";
    const sesSent: unknown[] = [];
    const ddbUpdates: unknown[] = [];

    const mockSes = {
      async send(cmd: unknown) {
        sesSent.push(cmd);
        return { MessageId: "ses-msg-1" };
      },
    };
    const mockCognito = {
      async send() {
        return {
          UserAttributes: [
            { Name: "email", Value: "verified.owner@example.com" },
            { Name: "email_verified", Value: "true" },
          ],
        };
      },
    };
    const mockDdb = {
      async send(cmd: { input?: { TableName?: string; Key?: unknown; Item?: unknown } }) {
        if (cmd.input?.Key || cmd.input?.Item) {
          ddbUpdates.push(cmd.input);
          return {};
        }
        if (cmd.input?.TableName === "ReminderPref-test") {
          return {
            Items: [
              {
                owner: { S: "user-sub-1" },
                email: { S: "owner@example.com" },
                emailEnabled: { BOOL: true },
                leadDaysCsv: { S: "3,1" },
                warrantyNoticeDays: { N: "30" },
              },
            ],
          };
        }
        return {
          Items: [
            {
              id: { S: "item-1" },
              owner: { S: "user-sub-1" },
              itemName: { S: "Camera Lens" },
              storeName: { S: "Best Buy" },
              price: { N: "250" },
              quantity: { N: "1" },
              status: { S: "ACTIVE" },
              returnDeadline: { S: "2027-01-02" },
            },
          ],
        };
      },
    };

    const sweep = await runReminderHandler(
      { referenceDate: "2026-12-30" },
      { ses: mockSes as never, ddb: mockDdb as never, cognito: mockCognito as never }
    );
    expect(sweep.status).toBe("ok");
    expect(sweep.sentCount).toBe(1);
    expect(sesSent).toHaveLength(1);
    expect(ddbUpdates.length).toBeGreaterThanOrEqual(2);

    // Rejects AppSync sendReminderEmail calls when email_verified is false
    await expect(
      sendRequestedReminder(
        {
          arguments: {
            kind: "return",
            itemName: "Lens",
            storeName: "Best Buy",
            price: 250,
            returnDeadline: "2027-01-02",
            daysLeft: 3,
          },
          identity: {
            claims: { email: "spoof@example.com", email_verified: false },
          },
        },
        {
          ses: mockSes as never,
          ddb: mockDdb as never,
          cognito: { async send() { return { UserAttributes: [] }; } } as never,
        }
      )
    ).rejects.toThrow(/verified email/);
  });
});
