import {
  parseObject,
  type AIInput,
  type AIUsage,
  type JsonObject,
  type PreparedImage,
} from "./ai-types";
import { settings } from "./settings";

const ENDPOINT = "https://api.openai.com/v1/responses";

/** US dollars per million tokens: [input, output]. */
const PRICES: Record<string, [number, number]> = {
  "gpt-6.3-astra": [8, 40],
  "gpt-6.2-sol": [2, 10],
  "gpt-6.1-terra": [1, 5],
  "gpt-6-luna": [0.1, 0.5],
};
const PRICE_PER_SEARCH = 0.01;

export class OpenAIError extends Error {
  constructor(
    public status: number,
    /** True when another model could still handle the same request. */
    public modelCannotDoThis: boolean
  ) {
    super(`OpenAI request failed (HTTP ${status}).`);
  }
}

interface OutputPart {
  type?: string;
  content?: { type?: string; text?: string; annotations?: { url?: string }[] }[];
  action?: { type?: string; url?: string; sources?: { url?: string }[] };
}

interface ResponseBody {
  status?: string;
  output?: OutputPart[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    input_tokens_details?: { cached_tokens?: number };
    output_tokens_details?: { reasoning_tokens?: number };
  };
}

function imagePart(image: PreparedImage): JsonObject {
  return {
    type: "input_image",
    image_url: `data:${image.mimeType};base64,${image.bytes.toString("base64")}`,
    detail: "auto",
  };
}

function requestBody(model: string, input: AIInput): JsonObject {
  const images = [...(input.image ? [input.image] : []), ...(input.images ?? [])];
  return {
    model,
    store: false,
    instructions: input.instructions,
    input: [
      {
        role: "user",
        content: [{ type: "input_text", text: input.text }, ...images.map(imagePart)],
      },
    ],
    max_output_tokens: input.maxOutputTokens,
    text: {
      format: { type: "json_schema", name: input.name, strict: true, schema: input.schema },
    },
    ...(/^gpt-6(?:[.-]|$)/.test(model) ? { reasoning: { effort: "low" } } : {}),
    ...(input.webSearch
      ? {
          tools: [
            {
              type: "web_search",
              filters: { allowed_domains: input.webSearch.domains },
              search_context_size: "low",
            },
          ],
          tool_choice: "required",
          max_tool_calls: 1,
          include: ["web_search_call.action.sources"],
        }
      : {}),
  };
}

/** Tells "this model can't do that" apart from other failures. */
function modelRejected(status: number, detail: string): boolean {
  if (status === 404) return /model/i.test(detail);
  if (status !== 400 && status !== 422) return false;
  return (
    /image|vision|input_image|json_schema|text.format|structured|schema|model/i.test(detail) &&
    /not support|unsupported|does not|invalid|unable|not available|not found|cannot|only/i.test(detail)
  );
}

async function failure(res: Response): Promise<OpenAIError> {
  const body = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; param?: string; code?: string };
  };
  const { message, param, code } = body.error ?? {};
  const detail = [message, param, code].filter(Boolean).join(" ");
  return new OpenAIError(res.status, modelRejected(res.status, detail));
}

function sourcesIn(output: OutputPart[]): string[] {
  const urls = output.flatMap((part) => [
    part.action?.url,
    ...(part.action?.sources ?? []).map((s) => s.url),
    ...(part.content ?? []).flatMap((c) => (c.annotations ?? []).map((a) => a.url)),
  ]);
  return Array.from(new Set(urls.filter((u): u is string => Boolean(u))));
}

function measureUsage(model: string, body: ResponseBody): AIUsage {
  const inputTokens = body.usage?.input_tokens ?? 0;
  const outputTokens = body.usage?.output_tokens ?? 0;
  const webSearches = (body.output ?? []).filter(
    (o) => o.type === "web_search_call" && (!o.action?.type || o.action.type === "search")
  ).length;
  const price = PRICES[model];
  return {
    inputTokens,
    outputTokens,
    reasoningTokens: body.usage?.output_tokens_details?.reasoning_tokens ?? 0,
    webSearches,
    estimatedCostUsd: price
      ? (inputTokens * price[0] + outputTokens * price[1]) / 1_000_000 +
        webSearches * PRICE_PER_SEARCH
      : null,
  };
}

/** One request to OpenAI. The reply always follows the given JSON schema. */
export async function callOpenAI(
  model: string,
  input: AIInput,
  timeoutMs: number
): Promise<{ data: JsonObject; usage: AIUsage }> {
  const started = Date.now();
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.openAiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(requestBody(model, input)),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw await failure(res);

  const body = (await res.json()) as ResponseBody;
  const output = body.output ?? [];
  const usage = measureUsage(model, body);
  // Counts only. What people send and what comes back is never logged.
  console.info(
    JSON.stringify({
      event: "openai_usage",
      operation: input.name,
      model,
      latencyMs: Date.now() - started,
      cachedInputTokens: body.usage?.input_tokens_details?.cached_tokens ?? null,
      ...usage,
    })
  );
  input.onSources?.(sourcesIn(output));
  if (body.status && body.status !== "completed") {
    throw new Error("OpenAI response was not completed.");
  }
  const text = output
    .filter((part) => part.type === "message")
    .flatMap((part) => part.content ?? [])
    .filter((c) => c.type === "output_text")
    .map((c) => c.text ?? "")
    .join("");
  return { data: parseObject(text), usage };
}
