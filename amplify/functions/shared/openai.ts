import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ContentBlock,
} from "@aws-sdk/client-bedrock-runtime";
import type { AIResult, PreparedImage } from "./types";

export const DEFAULT_OPENAI_MODEL = "gpt-6.2-sol";
const OPENAI_BUDGET_MS = 18_000;
const BEDROCK_TIMEOUT_MS = 5_000;

const bedrock = new BedrockRuntimeClient({
  region: process.env.AWS_REGION ?? "us-east-1",
  maxAttempts: 1,
});

export type JsonSchema = Record<string, unknown>;

export function objectSchema(properties: Record<string, JsonSchema>): JsonSchema {
  return {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

export function nullable(type: string, description?: string): JsonSchema {
  return description ? { type: [type, "null"], description } : { type: [type, "null"] };
}

class OpenAIError extends Error {
  constructor(
    message: string,
    public status: number,
    public unsupported: boolean
  ) {
    super(message);
  }
}

interface ResponseBody {
  status?: string;
  output?: {
    type?: string;
    content?: { type?: string; text?: string; annotations?: { url?: string }[] }[];
    action?: { url?: string; sources?: { url?: string }[] };
  }[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
    input_tokens_details?: { cached_tokens?: number };
    output_tokens_details?: { reasoning_tokens?: number };
  };
}

async function callOpenAI(
  model: string,
  input: AIInput,
  timeoutMs: number
): Promise<{ data: Record<string, unknown>; usage: AIUsage }> {
  const content: Record<string, unknown>[] = [
    { type: "input_text", text: input.text },
  ];
  for (const image of [...(input.image ? [input.image] : []), ...(input.images ?? [])]) {
    content.push({
      type: "input_image",
      image_url:
        "data:" +
        image.mimeType +
        ";base64," +
        image.bytes.toString("base64"),
      detail: "auto",
    });
  }
  const body: Record<string, unknown> = {
    model,
    store: false,
    instructions: input.instructions,
    input: [{ role: "user", content }],
    max_output_tokens: input.maxOutputTokens,
    text: {
      format: {
        type: "json_schema",
        name: input.name,
        strict: true,
        schema: input.schema,
      },
    },
  };
  if (/^gpt-6(?:[.-]|$)/.test(model)) body.reasoning = { effort: "low" };
  if (input.webSearch) {
    body.tools = [{
      type: "web_search",
      filters: { allowed_domains: input.webSearch.domains },
      search_context_size: "low",
    }];
    body.tool_choice = "required";
    body.max_tool_calls = 1;
    body.include = ["web_search_call.action.sources"];
  }

  const started = Date.now();
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.OPENAI_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    let detail = "";
    try {
      const err = (await res.json()) as {
        error?: { message?: string; param?: string; code?: string };
      };
      detail = [err.error?.message, err.error?.param, err.error?.code]
        .filter(Boolean)
        .join(" ");
    } catch {
      // Keep only the status when the error body is not JSON.
    }
    const unsupported =
      (res.status === 400 || res.status === 404 || res.status === 422) &&
      (modelRejected(res.status, detail));
    throw new OpenAIError("OpenAI request failed (HTTP " + res.status + ").", res.status, unsupported);
  }
  const data = (await res.json()) as ResponseBody;
  console.info(
    JSON.stringify({
      event: "openai_usage",
      webSearches: (data.output ?? []).filter((o) => o.type === "web_search_call" && (!(o.action as { type?: string } | undefined)?.type || (o.action as { type?: string }).type === "search")).length,
      operation: input.name,
      model,
      latencyMs: Date.now() - started,
      inputTokens: data.usage?.input_tokens ?? null,
      cachedInputTokens: data.usage?.input_tokens_details?.cached_tokens ?? null,
      outputTokens: data.usage?.output_tokens ?? null,
      reasoningTokens: data.usage?.output_tokens_details?.reasoning_tokens ?? null,
    })
  );
  const searches = (data.output ?? []).filter((o) => o.type === "web_search_call" && (!o.action || (o.action as { type?: string }).type === "search" || !(o.action as { type?: string }).type));
  const sources = new Set<string>();
  for (const o of data.output ?? []) {
    if (o.action?.url) sources.add(o.action.url);
    for (const src of o.action?.sources ?? []) if (src.url) sources.add(src.url);
    for (const c of o.content ?? []) {
      for (const a of c.annotations ?? []) if (a.url) sources.add(a.url);
    }
  }
  const usage: AIUsage = {
    inputTokens: data.usage?.input_tokens ?? 0,
    outputTokens: data.usage?.output_tokens ?? 0,
    reasoningTokens: data.usage?.output_tokens_details?.reasoning_tokens ?? 0,
    webSearches: searches.length,
    estimatedCostUsd: estimateCost(model, data.usage?.input_tokens ?? 0, data.usage?.output_tokens ?? 0, searches.length),
  };
  if (input.onSources) input.onSources(Array.from(sources));
  if (data.status && data.status !== "completed") {
    throw new Error("OpenAI response was not completed.");
  }
  const text = (data.output ?? [])
    .filter((o) => o.type === "message")
    .flatMap((o) => o.content ?? [])
    .filter((c) => c.type === "output_text")
    .map((c) => c.text ?? "")
    .join("");
  return { data: parseObject(text), usage };
}

export interface AIUsage {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  webSearches: number;
  estimatedCostUsd: number | null;
}

function estimateCost(model: string, input: number, output: number, searches: number): number | null {
  const rates: Record<string, [number, number]> = {
    "gpt-6.3-astra": [8, 40],
    "gpt-6.2-sol": [2, 10],
    "gpt-6.1-terra": [1, 5],
    "gpt-6-luna": [0.1, 0.5],
  };
  const rate = rates[model];
  if (!rate) return null;
  // OpenAI web search: $10 per 1,000 calls, plus token usage.
  return (input * rate[0] + output * rate[1]) / 1_000_000 + searches * 0.01;
}

function modelRejected(status: number, detail: string): boolean {
  if (status === 404) return /model/i.test(detail);
  return /image|vision|input_image|json_schema|text.format|structured|schema|model/i.test(detail) &&
    /not support|unsupported|does not|invalid|unable|not available|not found|cannot|only/i.test(detail);
}

export function parseObject(text: string): Record<string, unknown> {
  if (!text.trim()) throw new Error("AI returned an empty response.");
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("AI returned an invalid response.");
  }
  return parsed as Record<string, unknown>;
}

export interface AIInput {
  name: string;
  instructions: string;
  text: string;
  image?: PreparedImage;
  images?: PreparedImage[];
  schema: JsonSchema;
  maxOutputTokens: number;
  webSearch?: { domains: string[]; model?: string };
  onSources?: (sources: string[]) => void;
}

export async function generateStructured(
  input: AIInput,
  validate: (data: Record<string, unknown>) => Record<string, unknown>
): Promise<AIResult> {
  const started = Date.now();
  const primary = process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
  const fallbackModel =
    process.env.OPENAI_FALLBACK_MODEL?.trim() || "gpt-6.1-terra";
  const models = input.webSearch?.model
    ? [input.webSearch.model]
    : primary === fallbackModel ? [primary] : [primary, fallbackModel];

  if (process.env.OPENAI_API_KEY) {
    for (let i = 0; i < models.length; i += 1) {
      const remaining = OPENAI_BUDGET_MS - (Date.now() - started);
      if (remaining < 500) break;
      try {
        const result = await callOpenAI(models[i], input, remaining);
        return { data: validate(result.data), engine: "openai", model: models[i], usage: result.usage };
      } catch (err) {
        console.warn(
          JSON.stringify({
            event: "openai_error",
            operation: input.name,
            model: models[i],
            status: err instanceof OpenAIError ? err.status : null,
            error: err instanceof Error ? err.name : "Error",
          })
        );
        if (!(err instanceof OpenAIError && err.unsupported)) break;
      }
    }
  } else {
    console.warn(JSON.stringify({ event: "openai_error", operation: input.name, error: "MissingSecret" }));
  }

  if (input.webSearch || input.images?.length) {
    throw new Error("AI extraction is unavailable. Use on-device processing.");
  }
  const bedrockModel = process.env.BEDROCK_MODEL_ID?.trim();
  if (process.env.BEDROCK_FALLBACK_ENABLED === "true" && bedrockModel) {
    try {
      const content: ContentBlock[] = [{ text: input.text }];
      if (input.image) {
        content.unshift({
          image: {
            format: input.image.mimeType.split("/")[1] as "png" | "jpeg" | "webp" | "gif",
            source: { bytes: input.image.bytes },
          },
        });
      }
      const response = await bedrock.send(
        new ConverseCommand({
          modelId: bedrockModel,
          system: [
            {
              text:
                input.instructions +
                " Return ONLY a JSON object matching this JSON Schema: " +
                JSON.stringify(input.schema),
            },
          ],
          messages: [{ role: "user", content }],
          inferenceConfig: { temperature: 0, maxTokens: 2000 },
        }),
        { abortSignal: AbortSignal.timeout(BEDROCK_TIMEOUT_MS) }
      );
      const raw =
        response.output?.message?.content
          ?.map((b) => ("text" in b ? b.text ?? "" : ""))
          .join("") ?? "";
      const first = raw.indexOf("{");
      const last = raw.lastIndexOf("}");
      if (first < 0 || last < first) throw new Error("Bedrock returned an unparseable response.");
      return {
        data: validate(parseObject(raw.slice(first, last + 1))),
        engine: "bedrock",
        model: bedrockModel,
      };
    } catch (err) {
      console.warn(
        JSON.stringify({
          event: "bedrock_error",
          operation: input.name,
          error: err instanceof Error ? err.name : "Error",
        })
      );
    }
  }
  throw new Error("AI extraction is unavailable. Use on-device processing.");
}
