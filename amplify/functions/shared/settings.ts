/**
 * Every variable the functions read, in one place. Values are read when they are
 * used, because Amplify fills in the secret key while the function starts.
 *
 * The skill suggests the generated `$amplify/env/<name>` modules. They exist only
 * after a backend publish, and the website build type-checks this folder without
 * them, so this file uses the skill's fallback, process.env.
 */
const read = (name: string): string => process.env[name]?.trim() ?? "";

export const AWS_REGION = read("AWS_REGION") || "us-east-1";
export const DEFAULT_OPENAI_MODEL = "gpt-6.2-sol";
const DEFAULT_FALLBACK_MODEL = "gpt-6.1-terra";
const CHEAP_SEARCH_MODEL = "gpt-6-luna";

export const settings = {
  // AI
  openAiKey: () => read("OPENAI_API_KEY"),
  openAiModel: () => read("OPENAI_MODEL") || DEFAULT_OPENAI_MODEL,
  openAiFallbackModel: () => read("OPENAI_FALLBACK_MODEL") || DEFAULT_FALLBACK_MODEL,
  /** The cheap model for web search, unless someone chose another main model. */
  webSearchModel: () =>
    read("OPENAI_WEB_SEARCH_MODEL") ||
    (settings.openAiModel() === DEFAULT_OPENAI_MODEL ? CHEAP_SEARCH_MODEL : settings.openAiModel()),
  /** Empty unless the Bedrock backup is on. */
  bedrockModel: () => (read("BEDROCK_FALLBACK_ENABLED") === "true" ? read("BEDROCK_MODEL_ID") : ""),

  // Receipt photos
  bucket: () => read("RECEIPT_VAULT_BUCKET_NAME"),
  authUserPoolId: () => read("AUTH_USER_POOL_ID"),
  identityPoolId: () => read("AUTH_IDENTITY_POOL_ID"),

  // Reminder emails
  emailSender: () => read("SES_FROM_EMAIL"),
  appUrl: () => read("APP_URL") || "http://localhost:3000",
  userPoolId: () => read("USER_POOL_ID"),
  defaultLeadDays: () => process.env.REMINDER_DEFAULT_LEAD_DAYS ?? "7,3,1",
  itemTable: () => read("TRACKED_ITEM_TABLE_NAME"),
  preferenceTable: () => read("REMINDER_PREF_TABLE_NAME"),
  reminderLogTable: () => read("REMINDER_LOG_TABLE_NAME"),

  // Daily limits
  usageTable: () => read("USAGE_TABLE_NAME"),
  usageLimitOverride: (kind: string, scope: string) =>
    read(`USAGE_LIMIT_${kind.toUpperCase()}_${scope.toUpperCase()}`),
  isInLambda: () => Boolean(read("AWS_LAMBDA_FUNCTION_NAME")),
};
