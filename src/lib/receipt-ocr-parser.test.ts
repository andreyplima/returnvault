import { describe, expect, it } from "vitest";
import { findDateInLine, parseReceiptText } from "./receipt-ocr-parser";

const BIG_BOX = `BEST BUY #1234
Menlo Park Mall, Edison NJ
12/20/2026  3:41 PM

Sony WH-1000XM6            399.99
Serial: 5G8K2241
2 x USB-C Cable             19.98
DeWalt 20V Drill           149.00
Model: DCD771C2

SUBTOTAL                   568.97
TAX 6.625%                  37.69
TOTAL                      606.66
VISA ****5633              606.66
Receipt #: 0045 8821`;

const GROCERY = `KROGER
123 Main Street
Date: Dec 18, 2026
TR # 00881234

GV WHOLE MILK 078742351046 F   3.48 F
BANANAS                        1.24 F
  1.24 lb @ 1.00 /lb
EGGS LARGE 12 CT               4.99 F
2 @ 2.50
COUPON                        -1.00
SUBTOTAL                       8.71
TAX 0.00                       0.00
TOTAL                          8.71
CASH                          20.00
CHANGE                        11.29`;

const EMAIL = `From: Amazon.com <auto-confirm@amazon.com>
Subject: Your Amazon.com order #112-9048172-3318490

Hello Jordan,
Order placed: December 24, 2026
Arriving: December 27, 2026

Apple AirTag 4 Pack
Qty: 1
$99.99

Anker 240W USB-C Charging Cable (Qty: 2) $18.99

Item(s) Subtotal: $118.98
Estimated tax to be collected: $7.93
Grand Total: $126.91`;

const MESSY = `~~ 
W A T
TARGET
28/12/2026? 
12 28 2026
Din0 Saur Toy               1O.50
-- $
Blue Notebook               3,25 T
S/N`;

describe("browser receipt text parser", () => {
  it("parses a big-box receipt with serial and model numbers", () => {
    const r = parseReceiptText(BIG_BOX.replace("Receipt #: 0045 8821", "Receipt #: 00458821"));
    expect(r.storeName).toBe("Best Buy");
    expect(r.purchaseDate).toBe("2026-12-20");
    expect(r.orderNumber).toBe("00458821");
    expect(r.items.map((i) => [i.itemName, i.price, i.quantity])).toEqual([
      ["Sony WH-1000XM6", 399.99, 1],
      ["USB-C Cable", 9.99, 2],
      ["DeWalt 20V Drill", 149, 1],
    ]);
    expect(r.items[0].serialNumber).toBe("5G8K2241");
    expect(r.items[2].serialNumber).toBeNull();
    expect(r.items[2].modelNumber).toBe("DCD771C2");
    expect(r.subtotal).toBe(568.97);
    expect(r.tax).toBe(37.69);
    expect(r.total).toBe(606.66);
    expect(r.lowConfidenceFields).toEqual([]);
    expect(r.items[0].registrationUrl).toBe("https://productregistration.sony.com/");
  });

  it("does not treat a store number as an order number", () => {
    const r = parseReceiptText(BIG_BOX.split("\n").slice(0, -2).join("\n"));
    expect(r.orderNumber).toBe("");
    expect(r.lowConfidenceFields).toContain("orderNumber");
  });

  it("parses grocery items and ignores coupons, cash and change", () => {
    const r = parseReceiptText(`KROGER
123 Main Street
Date: Dec 18, 2026
Receipt No: 00881234

GV WHOLE MILK 078742351046 F   3.48 F
BANANAS                        1.24 F
  1.24 lb @ 1.00/lb
BLUEBERRIES
2 @ 2.50                     5.00
COUPON                        -1.00
SUBTOTAL                       8.72
TAX 0.00                       0.00
TOTAL                          8.72
CASH                          20.00
CHANGE                        11.28
`);
    expect(r.storeName).toBe("Kroger");
    expect(r.purchaseDate).toBe("2026-12-18");
    expect(r.orderNumber).toBe("00881234");
    expect(r.items.map((i) => [i.itemName, i.price, i.quantity])).toEqual([
      ["GV WHOLE MILK", 3.48, 1],
      ["BANANAS", 1.24, 1],
      ["BLUEBERRIES", 2.5, 2],
    ]);
    expect(r.total).toBe(8.72);
    // Coupon makes the printed subtotal differ from the item sum.
    expect(r.lowConfidenceFields).toContain("items");
  });

  it("parses an online order email and prefers the order date", () => {
    const r = parseReceiptText(EMAIL);
    expect(r.storeName).toBe("Amazon");
    expect(r.purchaseDate).toBe("2026-12-24");
    expect(r.orderNumber).toBe("112-9048172-3318490");
    expect(r.items.map((i) => [i.itemName, i.quantity])).toEqual([
      ["Apple AirTag 4 Pack", 1],
      ["Anker 240W USB-C Charging Cable", 2],
    ]);
    expect(r.items[1].price).toBe(9.5);
    expect(r.total).toBe(126.91);
    expect(r.subtotal).toBe(118.98);
    expect(r.tax).toBe(7.93);
  });

  it("recovers prices from a messy receipt and leaves missing values empty", () => {
    const r = parseReceiptText(MESSY);
    expect(r.storeName).toBe("Target");
    expect(r.purchaseDate).toBe("2026-12-28");
    expect(r.orderNumber).toBe("");
    expect(r.items.map((i) => [i.itemName, i.price])).toEqual([
      ["Din0 Saur Toy", 10.5],
      ["Blue Notebook", 3.25],
    ]);
    expect(r.total).toBeNull();
    expect(r.lowConfidenceFields).toEqual(
      expect.arrayContaining(["orderNumber", "total"])
    );
  });

  it("invents nothing for unreadable text", () => {
    const r = parseReceiptText("~~ ## ...");
    expect(r.storeName).toBe("");
    expect(r.purchaseDate).toBe("");
    expect(r.orderNumber).toBe("");
    expect(r.items).toEqual([]);
    expect(r.total).toBeNull();
    expect(r.lowConfidenceFields).toEqual(
      expect.arrayContaining(["storeName", "purchaseDate", "items", "total"])
    );
  });

  it("flags low OCR confidence and rejects impossible dates", () => {
    const r = parseReceiptText(`WALMART
2026-12-01
Lamp 20.00
TOTAL 20.00
Order # 998877`, {
      confidence: 40,
    });
    expect(r.items[0].lowConfidence).toBe(true);
    expect(r.lowConfidenceFields).toContain("purchaseDate");
    expect(findDateInLine("02/30/2026")).toBeNull();
    expect(findDateInLine("2026-12-01")).toBe("2026-12-01");
  });

  // Keep the alternate grocery sample from producing payment lines as items.
  it("skips grocery payment lines", () => {
    const r = parseReceiptText(GROCERY);
    expect(r.items.some((i) => /cash|change|coupon|total/i.test(i.itemName))).toBe(false);
  });
});
