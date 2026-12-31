export type JsonSchema = Record<string, unknown>;
export type JsonObject = Record<string, unknown>;

export interface PreparedImage {
  bytes: Buffer;
  mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
}

export interface AIInput {
  name: string;
  instructions: string;
  text: string;
  image?: PreparedImage;
  images?: PreparedImage[];
  schema: JsonSchema;
  maxOutputTokens: number;
  /** Searches these websites only. */
  webSearch?: { domains: string[]; model?: string };
  onSources?: (sources: string[]) => void;
}

export interface AIUsage {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  webSearches: number;
  estimatedCostUsd: number | null;
}

export interface AIResult {
  data: JsonObject;
  engine: "openai" | "bedrock";
  model: string;
  usage?: AIUsage;
}

/** Reads the model's reply. Anything but a JSON object is an error. */
export function parseObject(text: string): JsonObject {
  if (!text.trim()) throw new Error("AI returned an empty response.");
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("AI returned an invalid response.");
  }
  return parsed as JsonObject;
}
