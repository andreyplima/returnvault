import {
  BedrockRuntimeClient,
  ConverseCommand,
} from "@aws-sdk/client-bedrock-runtime";

interface DraftClaimArguments {
  claimType: "return" | "warranty" | "exception";
  storeName: string;
  orderNumber?: string | null;
  itemName: string;
  price: number;
  quantity?: number | null;
  purchaseDate: string;
  returnDeadline: string;
  warrantyEndDate?: string | null;
  issueDescription?: string | null;
  customerName?: string | null;
}

interface AppSyncEvent {
  arguments: DraftClaimArguments;
}

const bedrock = new BedrockRuntimeClient({
  region: process.env.AWS_REGION ?? "us-east-1",
});

const MODEL_ID = process.env.BEDROCK_MODEL_ID ?? "us.amazon.nova-lite-v1:0";

export const handler = async (event: AppSyncEvent) => {
  const args = event.arguments;
  const qty = Math.max(1, Number(args.quantity ?? 1));
  const total = args.price * qty;
  const amountLine =
    qty > 1
      ? `${qty} x $${args.price.toFixed(2)} ($${total.toFixed(2)} total)`
      : `$${total.toFixed(2)}`;

  const prompt = `Write a concise, polite, ready-to-send customer support email for a ${args.claimType} request.
Return ONLY valid JSON: { "subject": "string", "body": "string" }.

Details:
- Store: ${args.storeName}
- Order / Receipt #: ${args.orderNumber || "No order number recorded"}
- Item: ${args.itemName} (${amountLine})
- Purchase date: ${args.purchaseDate}
- Return deadline: ${args.returnDeadline}
- Warranty end date: ${args.warrantyEndDate || "Not applicable"}
- Customer note: ${args.issueDescription?.trim() || "None provided — keep factual and do NOT invent product defects or packaging claims."}
- Sign off as: ${args.customerName || "Customer"}

Keep the body under 180 words, clear, factual, and direct. Never invent defects, item condition, order numbers, or phone numbers.`;

  const command = new ConverseCommand({
    modelId: MODEL_ID,
    messages: [{ role: "user", content: [{ text: prompt }] }],
    inferenceConfig: {
      temperature: 0.2,
      maxTokens: 700,
    },
  });

  const response = await bedrock.send(command);
  const rawText =
    response.output?.message?.content
      ?.map((block) => ("text" in block ? block.text : ""))
      .join("") ?? "";

  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Bedrock returned an unparseable claim letter payload.");
  }

  return JSON.parse(jsonMatch[0]);
};
