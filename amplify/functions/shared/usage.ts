import { DynamoDBClient, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { easternDate } from "../../../src/lib/reminder-rules";

/**
 * Daily limits, counted in DynamoDB so they hold across every Lambda copy.
 * Each kind has a limit per person and a limit for the whole app. The OpenAI
 * monthly budget stays as the last safety net.
 */
export type UsageKind = "ai" | "email" | "reminder";

const LIMITS: Record<UsageKind, { user: number; app: number; label: string }> = {
  ai: { user: 20, app: 100, label: "AI requests" },
  email: { user: 5, app: 50, label: "reminder emails sent on request" },
  reminder: { user: 10, app: 150, label: "scheduled reminder emails" },
};

const defaultDdb = new DynamoDBClient({ region: process.env.AWS_REGION ?? "us-east-1" });

export class DailyLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DailyLimitError";
  }
}

/** Optional override, for example USAGE_LIMIT_AI_USER=30. */
function limitFor(kind: UsageKind, scope: "user" | "app"): number {
  const raw = process.env[`USAGE_LIMIT_${kind.toUpperCase()}_${scope.toUpperCase()}`];
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 0 ? n : LIMITS[kind][scope];
}

function isConditionFailure(err: unknown): boolean {
  return Boolean(
    err && typeof err === "object" && "name" in err &&
      err.name === "ConditionalCheckFailedException"
  );
}

/**
 * Counts one use, or throws a DailyLimitError with a message for the person.
 * Counts before the paid call, and any database error stops the call, so a
 * fault can never turn the limits off.
 */
export async function countUsage(
  sub: string | null | undefined,
  kind: UsageKind,
  ddb: Pick<DynamoDBClient, "send"> = defaultDdb,
  now: Date = new Date()
): Promise<void> {
  const tableName = process.env.USAGE_TABLE_NAME;
  if (!tableName) {
    if (process.env.AWS_LAMBDA_FUNCTION_NAME) {
      throw new Error("Daily limits are not set up. Try again later.");
    }
    return; // Local tests and scripts.
  }
  if (!sub) throw new Error("Sign in to use this feature.");

  const day = easternDate(now);
  const expiresAt = Math.floor(now.getTime() / 1000) + 3 * 24 * 60 * 60;
  const add = async (key: string, limit: number): Promise<boolean> => {
    if (limit <= 0) return false;
    try {
      await ddb.send(
        new UpdateItemCommand({
          TableName: tableName,
          Key: { pk: { S: key } },
          UpdateExpression: "SET expiresAt = :exp ADD #n :one",
          ConditionExpression: "attribute_not_exists(#n) OR #n < :limit",
          ExpressionAttributeNames: { "#n": "count" },
          ExpressionAttributeValues: {
            ":one": { N: "1" },
            ":limit": { N: String(limit) },
            ":exp": { N: String(expiresAt) },
          },
        })
      );
      return true;
    } catch (err) {
      if (isConditionFailure(err)) return false;
      console.error(JSON.stringify({ event: "usage_count_failed", kind }));
      throw new Error("Could not check the daily limit. Try again in a moment.");
    }
  };

  const reset = "It resets at midnight US Eastern time.";
  const userLimit = limitFor(kind, "user");
  if (!(await add(`${day}#${kind}#user#${sub}`, userLimit))) {
    throw new DailyLimitError(
      `Daily limit reached: ${userLimit} ${LIMITS[kind].label} per person. ${reset}`
    );
  }
  if (!(await add(`${day}#${kind}#app`, limitFor(kind, "app")))) {
    throw new DailyLimitError(
      `Daily limit reached for all ReturnVault users today. ${reset}`
    );
  }
}
