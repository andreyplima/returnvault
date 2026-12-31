import { describe, expect, it } from "vitest";
import {
  buildReminderEmailText,
  runReminderHandler,
} from "../../amplify/functions/send-reminders/handler";
import {
  addDays,
  getUpcomingReminders,
  matchesSelectedLeadDays,
} from "./dates";
import {
  brandSearchUrl,
  computeRegistrationDeadline,
  countPendingRegistrations,
  getRegistrationInfo,
  getRegistrationReminderHit,
  lookupBrand,
} from "./registration";
import { buildDemoItems, DEFAULT_REMINDER_PREFS } from "./sample-data";
import type { TrackedItem } from "./types";
import { withRegistrationSuggestions } from "./extractor";

const REF = "2026-12-30";

function baseItem(overrides: Partial<TrackedItem> = {}): TrackedItem {
  const purchaseDate = overrides.purchaseDate ?? "2026-12-20";
  return {
    id: "t1",
    storeName: "Best Buy",
    orderNumber: "BBY-1",
    itemName: "Sony WH-1000XM5 Wireless Headphones",
    category: "Audio",
    price: 349.99,
    quantity: 1,
    purchaseDate,
    returnWindowDays: 15,
    returnDeadline: addDays(purchaseDate, 15),
    warrantyMonths: 12,
    warrantyEndDate: "2027-12-20",
    status: "ACTIVE",
    sourceType: "photo",
    receiptImageUrl: null,
    receiptFileName: null,
    notes: "",
    createdAt: purchaseDate + "T12:00:00.000Z",
    ...overrides,
  };
}

describe("Warranty registration helper", () => {
  it("computes a registration deadline as purchase date + N days", () => {
    expect(computeRegistrationDeadline("2026-12-20", 30)).toBe("2027-01-19");
    expect(computeRegistrationDeadline("2026-02-27", 3)).toBe("2026-03-02");
    expect(computeRegistrationDeadline("2026-12-20", 0)).toBeNull();
    expect(computeRegistrationDeadline("2026-12-20", -5)).toBeNull();
  });

  it("looks up verified brand pages and falls back to a search link for unverified or unknown brands", () => {
    const sony = lookupBrand("Sony WH-1000XM5 Wireless Headphones", "Best Buy");
    expect(sony?.brand).toBe("Sony");
    expect(sony?.url).toBe("https://productregistration.sony.com/");

    const lg = lookupBrand('LG 27" UltraFine 4K IPS Monitor', "Costco Wholesale");
    expect(lg?.url).toBe("https://www.lg.com/us/support/product-registration");

    // Known brand whose page could not be verified: no invented URL
    const apple = lookupBrand("Apple Watch Series 11 GPS 46mm", "Apple Store");
    expect(apple?.brand).toBe("Apple");
    expect(apple?.url).toBeNull();

    const appleInfo = getRegistrationInfo(
      baseItem({ itemName: "Apple Watch Series 11 GPS 46mm", storeName: "Apple Store" }),
      REF
    );
    expect(appleInfo.urlKind).toBe("search");
    expect(appleInfo.url).toBe(brandSearchUrl("Apple"));
    expect(decodeURIComponent(appleInfo.url)).toContain("Apple product registration");

    // Unknown brand
    const jacket = getRegistrationInfo(
      baseItem({ itemName: "Patagonia Torrentshell 3L Rain Jacket", storeName: "REI Co-op" }),
      REF
    );
    expect(jacket.brandKnown).toBe(false);
    expect(jacket.urlKind).toBe("search");
    expect(decodeURIComponent(jacket.url)).toContain("Patagonia product registration");

    // "lg" must not match inside another word
    expect(lookupBrand("Algae supplement", "")).toBeNull();

    // Old records without registration fields still resolve
    const old = getRegistrationInfo(baseItem(), REF);
    expect(old.needed).toBe("unknown");
    expect(old.status).toBe("not_started");
    expect(old.pending).toBe(true);
  });

  it("schedules registration reminders with lead days, or 3 days after purchase then weekly up to 4 times", () => {
    const withDeadline = baseItem({
      registrationNeeded: "yes",
      registrationStatus: "not_started",
      registrationDeadline: "2027-01-02",
    });
    const hit = (item: TrackedItem, day: string) =>
      getRegistrationReminderHit(item, day, [7, 3, 1], matchesSelectedLeadDays);

    expect(hit(withDeadline, "2026-12-30")?.daysLeft).toBe(3);
    expect(hit(withDeadline, "2027-01-01")?.daysLeft).toBe(1);
    expect(hit(withDeadline, "2026-12-24")).toBeNull(); // 9 days left: outside every lead bucket
    expect(hit(withDeadline, "2027-01-03")).toBeNull();

    const noDeadline = baseItem({
      purchaseDate: "2026-12-06",
      registrationNeeded: "yes",
      registrationStatus: "not_started",
    });
    expect(hit(noDeadline, "2026-12-09")?.occurrence).toBe(1);
    expect(hit(noDeadline, "2026-12-16")?.occurrence).toBe(2);
    expect(hit(noDeadline, "2026-12-23")?.occurrence).toBe(3);
    expect(hit(noDeadline, "2026-12-30")?.occurrence).toBe(4);
    expect(hit(noDeadline, "2027-01-06")).toBeNull();
    // A step stays listed until the next one, so a missed day is not lost.
    expect(hit(noDeadline, "2026-12-08")).toBeNull();
    expect(hit(noDeadline, "2026-12-10")).toMatchObject({ occurrence: 1, date: "2026-12-09" });

    // Registered or not needed: no reminders. A saved deadline is reason enough.
    expect(hit({ ...withDeadline, registrationStatus: "registered" }, "2026-12-30")).toBeNull();
    expect(hit({ ...withDeadline, registrationStatus: "not_needed" }, "2026-12-30")).toBeNull();
    expect(hit({ ...withDeadline, registrationNeeded: "no" }, "2026-12-30")).toBeNull();
    expect(hit({ ...withDeadline, registrationNeeded: "unknown" }, "2026-12-30")?.daysLeft).toBe(3);
    expect(hit({ ...noDeadline, registrationNeeded: "unknown" }, "2026-12-16")).toBeNull();
  });

  it("includes registration reminders in the in-app reminders list and counts pending registrations", () => {
    const items = buildDemoItems(REF);
    const reminders = getUpcomingReminders(items, DEFAULT_REMINDER_PREFS, REF);
    const registration = reminders.filter((r) => r.kind === "registration");
    expect(registration.map((r) => r.item.id).sort()).toEqual([
      "demo-drill",
      "demo-headphones",
    ]);

    // Demo states: headphones due soon, espresso registered, watch not needed
    const byId = new Map(items.map((i) => [i.id, getRegistrationInfo(i, REF)]));
    expect(byId.get("demo-headphones")?.daysLeft).toBe(3);
    expect(byId.get("demo-espresso")?.status).toBe("registered");
    expect(byId.get("demo-watch")?.status).toBe("not_needed");
    expect(countPendingRegistrations(items, REF)).toBe(
      items.filter((i) => getRegistrationInfo(i, REF).pending).length
    );
    expect(countPendingRegistrations(items, REF)).toBeGreaterThanOrEqual(2);
  });

  it("adds offline brand registration suggestions to extracted receipts", () => {
    const enriched = withRegistrationSuggestions({
      storeName: "Target",
      orderNumber: "",
      purchaseDate: REF,
      suggestedReturnDays: 90,
      returnPolicyReason: "",
      extractionEngine: "local-parser",
      confidenceNote: "",
      items: [
        {
          itemName: "Dyson V12 Detect Slim Cordless Vacuum",
          category: "Home",
          price: 499.99,
          quantity: 1,
          suggestedWarrantyMonths: 24,
          warrantyReason: "",
        },
      ],
    });
    expect(enriched.items[0].registrationUrl).toBe("https://www.dyson.com/registration");
    expect(enriched.items[0].registrationNeeded).toBe("unknown");
  });

  it("sends scheduled registration reminder emails only for unregistered items marked needed", async () => {
    process.env.TRACKED_ITEM_TABLE_NAME = "TrackedItem-test";
    process.env.SES_FROM_EMAIL = "sender@example.com";
    process.env.REMINDER_PREF_TABLE_NAME = "ReminderPref-test";
    process.env.REMINDER_LOG_TABLE_NAME = "ReminderLog-test";
    process.env.USER_POOL_ID = "us-east-1_TestPool";
    const subjects: string[] = [];
    const recipients: string[][] = [];
    const mockSes = {
      async send(cmd: { input?: { Message?: { Subject?: { Data?: string } }; Destination?: { ToAddresses?: string[] } } }) {
        subjects.push(cmd.input?.Message?.Subject?.Data ?? "");
        recipients.push(cmd.input?.Destination?.ToAddresses ?? []);
        return { MessageId: "ses-reg" };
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
    const row = (id: string, extra: Record<string, unknown>) => ({
      id: { S: id },
      owner: { S: "user-sub-1" },
      itemName: { S: "Sony Headphones" },
      storeName: { S: "Best Buy" },
      price: { N: "349.99" },
      quantity: { N: "1" },
      status: { S: "ACTIVE" },
      purchaseDate: { S: "2026-12-06" },
      returnDeadline: { S: "2026-12-21" },
      ...extra,
    });
    const mockDdb = {
      async send(cmd: { input?: { TableName?: string; Key?: unknown; Item?: unknown } }) {
        if (cmd.input?.Key || cmd.input?.Item) return {};
        if (cmd.input?.TableName === "ReminderPref-test") {
          return {
            Items: [
              {
                owner: { S: "user-sub-1" },
                emailEnabled: { BOOL: true },
                leadDaysCsv: { S: "7,3,1" },
                warrantyNoticeDays: { N: "30" },
              },
            ],
          };
        }
        return {
          Items: [
            row("reg-deadline", {
              registrationNeeded: { S: "yes" },
              registrationStatus: { S: "not_started" },
              registrationDeadline: { S: "2027-01-02" },
            }),
            row("reg-nodl", {
              registrationNeeded: { S: "yes" },
              registrationStatus: { S: "not_started" },
            }),
            row("reg-done", {
              registrationNeeded: { S: "yes" },
              registrationStatus: { S: "registered" },
              registrationDeadline: { S: "2027-01-02" },
            }),
          ],
        };
      },
    };

    const sweep = await runReminderHandler(
      { referenceDate: REF },
      { ses: mockSes as never, ddb: mockDdb as never, cognito: mockCognito as never }
    );
    expect(sweep.status).toBe("ok");
    const registrationSubjects = subjects.filter((s) => /regist(er|ration) (warranty|reminder)/i.test(s));
    expect(registrationSubjects).toHaveLength(2);
    expect(registrationSubjects.some((s) => s.includes("3 days left to register warranty"))).toBe(true);
    for (const to of recipients) expect(to).toEqual(["verified.owner@example.com"]);

    const mail = buildReminderEmailText({
      kind: "registration",
      itemName: "Sony Headphones",
      storeName: "Best Buy",
      price: 349.99,
      deadlineDate: "2027-01-02",
      daysLeft: 3,
      appUrl: "https://example.com",
    });
    expect(mail.textBody).toContain("Registration deadline: 2027-01-02");
    expect(mail.textBody).toContain("Some brands require or recommend registration");
  });
});
