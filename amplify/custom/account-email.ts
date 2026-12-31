import { Stack } from "aws-cdk-lib";
import type { CfnUserPool } from "aws-cdk-lib/aws-cognito";

/**
 * Optional: sends account codes from your own domain through Amazon SES instead
 * of Cognito's shared address. Use it only after AWS approves SES production
 * access. Before that, codes reach verified addresses only, so nobody new could
 * sign up.
 */
export function useOwnAccountEmailSender(userPool: CfnUserPool, sender: string): void {
  const domain = /^[^\s@<>]+@([^\s@<>]+\.[^\s@<>]+)$/.exec(sender)?.[1];
  if (!domain) throw new Error("AUTH_FROM_EMAIL must be a plain email address.");
  userPool.emailConfiguration = {
    emailSendingAccount: "DEVELOPER",
    from: `ReturnVault <${sender}>`,
    sourceArn: Stack.of(userPool).formatArn({
      service: "ses",
      resource: "identity",
      resourceName: domain,
    }),
  };
}
