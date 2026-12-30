import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ContentBlock,
} from "@aws-sdk/client-bedrock-runtime";

interface ExtractArguments {
  sourceType: "photo" | "email";
  emailText?: string | null;
  imageBase64?: string | null;
  imageMimeType?: string | null;
  fileName?: string | null;
}

interface AppSyncEvent {
  arguments: ExtractArguments;
}

const bedrock = new BedrockRuntimeClient({
  region: process.env.AWS_REGION ?? "us-east-1",
});

const MODEL_ID = process.env.BEDROCK_MODEL_ID ?? "us.amazon.nova-lite-v1:0";

const SYSTEM_PROMPT = `You extract purchase details from store receipts or order confirmation emails.
Return ONLY valid JSON with this exact shape:
{
  "storeName": "string",
  "orderNumber": "string",
  "purchaseDate": "YYYY-MM-DD",
  "suggestedReturnDays": number,
  "returnPolicyReason": "string",
  "items": [
    {
      "itemName": "string",
      "category": "Electronics|Home|Apparel|Audio|Outdoor|Tools|General",
      "price": number,
      "quantity": number,
      "suggestedWarrantyMonths": number,
      "warrantyReason": "string",
      "brand": "string",
      "serialNumber": "string",
      "registrationNeeded": "yes|no|unknown",
      "registrationUrl": "string"
    }
  ]
}
Use realistic retailer policies (Apple 14d, Best Buy 15d, Amazon/Target/Home Depot 30d, Costco 90d, REI 365d) and standard manufacturer warranties (electronics 12m, appliances/tools 24-36m, apparel 0-6m).
For each item, set "brand" to the manufacturer if visible. Set "serialNumber" only if a serial or model number is printed, otherwise "".
Set "registrationNeeded" to "yes" only if the receipt or email mentions product registration, otherwise "unknown" (use "no" only for items that clearly have no warranty, such as groceries). Never guess a registration URL: always return "registrationUrl": "" and let the app look it up.`;

function mapImageFormat(mimeType?: string | null): "png" | "jpeg" | "webp" | "gif" {
  const lower = (mimeType ?? "").toLowerCase();
  if (lower.includes("png")) return "png";
  if (lower.includes("webp")) return "webp";
  if (lower.includes("gif")) return "gif";
  return "jpeg";
}

export const handler = async (event: AppSyncEvent) => {
  const args = event.arguments;
  const contentBlocks: ContentBlock[] = [];

  if (args.sourceType === "photo" && args.imageBase64) {
    const cleanBase64 = args.imageBase64.replace(/^data:image\/\w+;base64,/, "");
    contentBlocks.push({
      image: {
        format: mapImageFormat(args.imageMimeType),
        source: {
          bytes: Buffer.from(cleanBase64, "base64"),
        },
      },
    });
    contentBlocks.push({
      text: `Extract all receipt line items, store name, purchase date, order number, suggested return window in days, and suggested warranty length in months from this receipt image (${args.fileName ?? "uploaded-receipt"}).`,
    });
  } else {
    contentBlocks.push({
      text: `Extract store name, order number, purchase date, line items, prices, suggested return window in days, and suggested warranty length in months from this order email:\n\n${args.emailText ?? ""}`,
    });
  }

  const command = new ConverseCommand({
    modelId: MODEL_ID,
    system: [{ text: SYSTEM_PROMPT }],
    messages: [{ role: "user", content: contentBlocks }],
    inferenceConfig: {
      temperature: 0.1,
      maxTokens: 1200,
    },
  });

  const response = await bedrock.send(command);
  const rawText =
    response.output?.message?.content
      ?.map((block) => ("text" in block ? block.text : ""))
      .join("") ?? "";

  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Bedrock returned an unparseable receipt payload.");
  }

  return JSON.parse(jsonMatch[0]);
};
