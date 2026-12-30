import { defineFunction } from "@aws-amplify/backend";

export const draftClaim = defineFunction({
  name: "draft-claim",
  entry: "./handler.ts",
  timeoutSeconds: 30,
  memoryMB: 256,
  environment: {
    BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID ?? "us.amazon.nova-lite-v1:0",
  },
});
