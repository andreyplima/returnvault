import { DynamoDBClient, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { easternDate } from "../../../src/lib/reminder-rules";
import { AWS_REGION, settings } from "./settings";

/**
 * Daily limits, counted in DynamoDB so they hold across every running copy of a
 * function. Each kind has a limit per person and one for the whole app.
 */
const LIMITS = {
  ai: { user: 20, app: 100, label: "AI requests" },
  email: { user: 5, app: 50, label: "reminder emails sent on request" },
  reminder: { user: 10, app: 150, label: "scheduled reminder emails" },
} as const;

export type UsageKind = keyof typeof LIMITS;
type Database = Pick<DynamoDBClient, "send">;

const KEEP_SECONDS = 3 * 24 * 60 * 60;
const RESETS = "It resets at midnight US Eastern time.";
const defaultDatabase = new DynamoDBClient({ region: AWS_REGION });

export class DailyLimitError extends Error {
  name = "DailyLimitError";
}

/** Can be changed without new code, for example USAGE_LIMIT_AI_USER=30. */
function limitFor(kind: UsageKind, scope: "user" | "app"): number {
  const override = settings.usageLimitOverride(kind, scope);
  const n = Number(override);
  return override && Number.isInteger(n) && n >= 0 ? n : LIMITS[kind][scope];
}

export function isConditionFailure(err: unknown): boolean {
  return err instanceof Error && err.name === "ConditionalCheckFailedException";
}

/** Adds one to a counter, or returns false when the counter is at its limit. */
async function addOne(db: Database, pk: string, limit: number, expiresAt: number): Promise<boolean> {
  if (limit <= 0) return false;
  try {
    await db.send(
      new UpdateItemCommand({
        TableName: settings.usageTable(),
        Key: { pk: { S: pk } },
        UpdateExpression: "SET expiresAt = :expires ADD #count :one",
        ConditionExpression: "attribute_not_exists(#count) OR #count < :limit",
        ExpressionAttributeNames: { "#count": "count" },
        ExpressionAttributeValues: {
          ":one": { N: "1" },
          ":limit": { N: String(limit) },
          ":expires": { N: String(expiresAt) },
        },
      })
    );
    return true;
  } catch (err) {
    if (isConditionFailure(err)) return false;
    console.error(JSON.stringify({ event: "usage_count_failed", kind: pk.split("#")[1] }));
    throw new Error("Could not check the daily limit. Try again in a moment.");
  }
}

/**
 * Counts one use before the paid call, or throws a message for the person. Any
 * database error stops the call, so a fault can never turn the limits off.
 */
export async function countUsage(
  sub: string | null | undefined,
  kind: UsageKind,
  db: Database = defaultDatabase,
  now: Date = new Date()
): Promise<void> {
  if (!settings.usageTable()) {
    if (!settings.isInLambda()) return; // Local tests and scripts.
    throw new Error("Daily limits are not set up. Try again later.");
  }
  if (!sub) throw new Error("Sign in to use this feature.");

  const day = easternDate(now);
  const expiresAt = Math.floor(now.getTime() / 1000) + KEEP_SECONDS;
  const perPerson = limitFor(kind, "user");
  if (!(await addOne(db, `${day}#${kind}#user#${sub}`, perPerson, expiresAt))) {
    throw new DailyLimitError(
      `Daily limit reached: ${perPerson} ${LIMITS[kind].label} per person. ${RESETS}`
    );
  }
  if (!(await addOne(db, `${day}#${kind}#app`, limitFor(kind, "app"), expiresAt))) {
    throw new DailyLimitError(`Daily limit reached for all ReturnVault users today. ${RESETS}`);
  }
}
