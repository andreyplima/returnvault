import { defineFunction, secret } from "@aws-amplify/backend";

export const draftClaim = defineFunction({
  name: "draft-claim",
  entry: "./handler.ts",
  timeoutSeconds: 30,
  memoryMB: 256,
  environment: {
    OPENAI_API_KEY: secret("OPENAI_API_KEY"),
    OPENAI_MODEL: process.env.OPENAI_MODEL || "gpt-6.3-astra",
    OPENAI_FALLBACK_MODEL: process.env.OPENAI_FALLBACK_MODEL || "gpt-6.2-sol",
    BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID ?? "",
    BEDROCK_FALLBACK_ENABLED:
      process.env.BEDROCK_FALLBACK_ENABLED === "true" ? "true" : "false",
  },
});
