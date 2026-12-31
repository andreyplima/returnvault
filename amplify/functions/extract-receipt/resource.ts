import { defineFunction, secret } from "@aws-amplify/backend";

export const extractReceipt = defineFunction({
  name: "extract-receipt",
  entry: "./handler.ts",
  timeoutSeconds: 30,
  memoryMB: 1536,
  environment: {
    OPENAI_API_KEY: secret("OPENAI_API_KEY"),
    OPENAI_MODEL: process.env.OPENAI_MODEL || "gpt-6.2-sol",
    OPENAI_FALLBACK_MODEL: process.env.OPENAI_FALLBACK_MODEL || "gpt-6.1-terra",
    BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID ?? "",
    BEDROCK_FALLBACK_ENABLED:
      process.env.BEDROCK_FALLBACK_ENABLED === "true" ? "true" : "false",
  },
});
