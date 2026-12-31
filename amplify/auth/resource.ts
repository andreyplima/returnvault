import { defineAuth } from "@aws-amplify/backend";

/**
 * Amazon Cognito authentication (Amplify Gen 2).
 * Email + password sign-in fits within the AWS Cognito free tier (10,000 MAUs).
 */
export const auth = defineAuth({
  loginWith: {
    email: {
      verificationEmailStyle: "CODE",
      // Cognito sends this same email for a new account and for a password reset.
      verificationEmailSubject: "Your ReturnVault code",
      verificationEmailBody: (createCode) =>
        `Your ReturnVault code is ${createCode()}. Enter it in ReturnVault to confirm your email or choose a new password. If you did not ask for it, ignore this email.`,
    },
  },
});
