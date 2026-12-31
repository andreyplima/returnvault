import { RemovalPolicy, type Stack } from "aws-cdk-lib";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";

/**
 * Daily usage counters. A table of its own, in a stack of its own, so nothing
 * depends in a circle on the app data. Rows delete themselves after three days.
 */
export function createUsageTable(stack: Stack): Table {
  return new Table(stack, "UsageCounters", {
    partitionKey: { name: "pk", type: AttributeType.STRING },
    billingMode: BillingMode.PAY_PER_REQUEST,
    timeToLiveAttribute: "expiresAt",
    removalPolicy: RemovalPolicy.DESTROY,
  });
}
