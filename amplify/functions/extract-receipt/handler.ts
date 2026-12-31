import type { JsonObject } from "../shared/ai-types";
import { normalizeReceipt, readReceipt, type ReceiptEvent } from "./receipt";
import { handleRegistration, isRegistrationRequest, type RegistrationEvent } from "./registration";

export { normalizeReceipt };

/**
 * Answers the extractReceipt query. `sourceType` says what to read: a receipt
 * photo, an order email, or one of the warranty registration steps.
 */
export const handler = async (event: ReceiptEvent | RegistrationEvent): Promise<JsonObject> => {
  const { sourceType } = event.arguments;
  if (isRegistrationRequest(sourceType)) return handleRegistration(event as RegistrationEvent);
  if (sourceType === "photo" || sourceType === "email") return readReceipt(event);
  throw new Error("Unsupported receipt source.");
};
