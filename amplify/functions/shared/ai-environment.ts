import { secret } from "@aws-amplify/backend";

/** Build-time switch: the Bedrock backup is off unless someone turns it on. */
export const bedrockFallbackEnabled = process.env.BEDROCK_FALLBACK_ENABLED === "true";

/**
 * Settings for the functions that call an AI model. The key is an Amplify
 * secret: only its name is here, and the Lambda reads the value when it starts.
 */
export const aiEnvironment = {
  OPENAI_API_KEY: secret("OPENAI_API_KEY"),
  OPENAI_MODEL: process.env.OPENAI_MODEL || "gpt-6.2-sol",
  OPENAI_FALLBACK_MODEL: process.env.OPENAI_FALLBACK_MODEL || "gpt-6.1-terra",
  BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID ?? "",
  BEDROCK_FALLBACK_ENABLED: bedrockFallbackEnabled ? "true" : "false",
};
