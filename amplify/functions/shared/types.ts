export interface PreparedImage {
  bytes: Buffer;
  mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
}

export interface AIResult {
  data: Record<string, unknown>;
  engine: "openai" | "bedrock";
  model: string;
  usage?: import("./openai").AIUsage;
}
