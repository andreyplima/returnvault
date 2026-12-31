import { Stack } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import type { IFunction } from "aws-cdk-lib/aws-lambda";
import type { IBucket } from "aws-cdk-lib/aws-s3";

/**
 * What the receipt reader can do in the bucket. It can read receipt photos but
 * never change or delete one. It also keeps two working folders of its own.
 */
export function allowReadingReceipts(fn: IFunction, bucket: IBucket): void {
  const allow = (folder: string, ...actions: string[]) =>
    fn.addToRolePolicy(
      new PolicyStatement({ actions, resources: [bucket.arnForObjects(`${folder}/*`)] })
    );
  allow("receipts", "s3:GetObject");
  // Photos sent inline by older clients, deleted again after reading.
  allow("extraction-temp", "s3:GetObject", "s3:PutObject", "s3:DeleteObject");
  // Registration pages found on official brand websites.
  allow("registration-url-cache", "s3:GetObject", "s3:PutObject");
}

/** Only the two model families the app can use as a backup. */
export function allowBedrockFallback(fn: IFunction): void {
  fn.addToRolePolicy(
    new PolicyStatement({
      actions: ["bedrock:InvokeModel"],
      resources: [
        "arn:aws:bedrock:*::foundation-model/amazon.nova-*",
        "arn:aws:bedrock:*::foundation-model/anthropic.claude-*",
        "arn:aws:bedrock:*:*:inference-profile/us.amazon.nova-*",
        "arn:aws:bedrock:*:*:inference-profile/us.anthropic.claude-*",
      ],
    })
  );
}

/** Sending from the SES identities of this account and region only. */
export function allowSendingEmail(fn: IFunction): void {
  fn.addToRolePolicy(
    new PolicyStatement({
      actions: ["ses:SendEmail"],
      resources: [
        Stack.of(fn).formatArn({ service: "ses", resource: "identity", resourceName: "*" }),
      ],
    })
  );
}
