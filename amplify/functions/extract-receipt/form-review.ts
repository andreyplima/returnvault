import {
  normalizePacket,
  objectValue,
  textValue,
  type ReviewCheck,
} from "../../../src/lib/registration-packet";
import type { JsonObject } from "../shared/ai-types";
import { loadReceiptImage } from "../shared/images";
import { UNTRUSTED, generateStructured, modelInfo, nullable, objectSchema } from "../shared/openai";
import { countUsage } from "../shared/usage";
import type { RegistrationEvent } from "./registration";

const NOTHING_READ: ReviewCheck = {
  field: "Form",
  status: "warn",
  expected: null,
  observed: null,
  note: "No form fields could be read. Upload clearer screenshots.",
};

function readCheck(raw: unknown): ReviewCheck {
  const c = objectValue(raw);
  return {
    field: textValue(c.field, 80) || "Form",
    status: c.status === "pass" || c.status === "fail" ? c.status : "warn",
    expected: textValue(c.expected, 300) || null,
    observed: textValue(c.observed, 300) || null,
    note: textValue(c.note, 200),
  };
}

function readChecks(data: JsonObject): JsonObject {
  const found = Array.isArray(data.checks) ? data.checks.slice(0, 25).map(readCheck) : [];
  const checks = found.length ? found : [NOTHING_READ];
  const has = (status: string) => checks.some((c) => c.status === status);
  return { checks, overall: has("fail") ? "fail" : has("warn") ? "warn" : "pass" };
}

/** Compares screenshots of a filled-in form with the saved product details. */
export async function reviewForm(event: RegistrationEvent, payload: JsonObject) {
  const paths = (event.arguments.imagePaths ?? []).filter((p): p is string => Boolean(p));
  if (paths.length < 1 || paths.length > 3) {
    throw new Error("Upload between one and three screenshots.");
  }
  const packet = Object.fromEntries(
    Object.entries(normalizePacket(payload.packet)).filter(([, value]) => value)
  );
  const images = await Promise.all(
    paths.map((imagePath) =>
      loadReceiptImage({ ...event, arguments: { ...event.arguments, imagePath } })
    )
  );
  await countUsage(event.identity?.sub, "ai");

  const result = await generateStructured(
    {
      name: "registration_form_review",
      instructions:
        "Compare screenshots of a user's filled-in product registration form with the ReturnVault reference data. Return a concise checklist. For each visible filled field, mark pass if it matches (equivalent date formats, currency formats, phone formatting, and state abbreviations are fine), fail if it differs (such as a serial number typo or wrong date), or warn if it cannot be read confidently or has no reference value. Mark required fields that are empty as fail. Mark suspicious selections as warn: wrong product category or brand, checked newsletter/marketing opt-ins, preselected extended warranties, or unexpected subscriptions. If several screenshots overlap, treat them as one form. Do not fail fields that are merely outside the screenshots. If the images do not show a registration form, return a single fail. Use short field names and notes under 15 words. Do not claim that anything was submitted. Return at most 20 checks." +
        UNTRUSTED,
      text: `ReturnVault reference data: ${JSON.stringify(packet)}`,
      images,
      schema: objectSchema({
        checks: {
          type: "array",
          items: objectSchema({
            field: { type: "string" },
            status: { type: "string", enum: ["pass", "warn", "fail"] },
            expected: nullable("string"),
            observed: nullable("string"),
            note: { type: "string" },
          }),
        },
      }),
      maxOutputTokens: 2000,
    },
    readChecks
  );
  return { ...result.data, ...modelInfo(result) };
}
