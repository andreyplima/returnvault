import { defineFunction } from "@aws-amplify/backend";
import { aiEnvironment } from "../shared/ai-environment";

/** Reads receipts, order emails and product labels. Memory is for resizing photos. */
export const extractReceipt = defineFunction({
  name: "extract-receipt",
  entry: "./handler.ts",
  runtime: 22,
  timeoutSeconds: 30,
  memoryMB: 1536,
  environment: aiEnvironment,
});
