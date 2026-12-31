import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ContentBlock,
  type ImageFormat,
} from "@aws-sdk/client-bedrock-runtime";
import { parseObject, type AIInput, type JsonObject } from "./ai-types";
import { AWS_REGION } from "./settings";

const TIMEOUT_MS = 5_000;
const bedrock = new BedrockRuntimeClient({ region: AWS_REGION, maxAttempts: 1 });

/** The backup when OpenAI fails. Used only if someone turns it on. */
export async function callBedrock(modelId: string, input: AIInput): Promise<JsonObject> {
  const content: ContentBlock[] = [{ text: input.text }];
  if (input.image) {
    const format = input.image.mimeType.split("/")[1] as ImageFormat;
    content.unshift({ image: { format, source: { bytes: input.image.bytes } } });
  }
  const response = await bedrock.send(
    new ConverseCommand({
      modelId,
      system: [
        {
          text: `${input.instructions} Return ONLY a JSON object matching this JSON Schema: ${JSON.stringify(input.schema)}`,
        },
      ],
      messages: [{ role: "user", content }],
      inferenceConfig: { temperature: 0, maxTokens: 2000 },
    }),
    { abortSignal: AbortSignal.timeout(TIMEOUT_MS) }
  );
  const reply = (response.output?.message?.content ?? [])
    .map((block) => ("text" in block ? block.text ?? "" : ""))
    .join("");
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Bedrock returned an unparseable response.");
  return parseObject(reply.slice(start, end + 1));
}
