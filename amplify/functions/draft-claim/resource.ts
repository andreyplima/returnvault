import { defineFunction } from "@aws-amplify/backend";
import { aiEnvironment } from "../shared/ai-environment";

/** Writes return and warranty letters. */
export const draftClaim = defineFunction({
  name: "draft-claim",
  entry: "./handler.ts",
  runtime: 22,
  timeoutSeconds: 30,
  memoryMB: 256,
  environment: aiEnvironment,
});
