import type { JsonObject } from "../shared/ai-types";
import type { ImageArguments, ImageEvent } from "../shared/images";
import { objectValue } from "../../../src/lib/registration-packet";
import { reviewForm } from "./form-review";
import { prepareProduct, readLabel } from "./product-details";
import { findRegistrationPage } from "./registration-page";

export interface RegistrationEvent extends ImageEvent {
  arguments: ImageArguments & {
    sourceType: string;
    payload?: string | null;
    imagePaths?: (string | null)[] | null;
  };
}

const MAX_PAYLOAD_LENGTH = 15_000;

type Step = (event: RegistrationEvent, payload: JsonObject) => Promise<object>;

/** The warranty registration steps, by the name the app sends in `sourceType`. */
const STEPS = new Map<string, Step>([
  ["label", (event) => readLabel(event)],
  ["prepare", (event, payload) => prepareProduct(payload, event.identity?.sub)],
  ["registration-link", (event, payload) => findRegistrationPage(payload, event.identity?.sub)],
  ["review", (event, payload) => reviewForm(event, payload)],
]);

export const isRegistrationRequest = (sourceType: string): boolean => STEPS.has(sourceType);

function readPayload(raw: string): JsonObject {
  if (raw.length > MAX_PAYLOAD_LENGTH) throw new Error("Registration data is too large.");
  try {
    return objectValue(JSON.parse(raw));
  } catch {
    throw new Error("Invalid registration data.");
  }
}

export async function handleRegistration(event: RegistrationEvent): Promise<JsonObject> {
  const payload = readPayload(event.arguments.payload ?? "{}");
  const step = STEPS.get(event.arguments.sourceType);
  if (!step) throw new Error("Unsupported receipt source.");
  return { ...(await step(event, payload)) };
}
