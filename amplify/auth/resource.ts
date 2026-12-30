import { defineAuth } from "@aws-amplify/backend";

/**
 * Amazon Cognito authentication (Amplify Gen 2).
 * Email + password sign-in fits within the AWS Cognito free tier (10,000 MAUs).
 */
export const auth = defineAuth({
  loginWith: {
    email: {
      verificationEmailStyle: "CODE",
      verificationEmailSubject: "Verify your ReturnVault account",
      verificationEmailBody: (createCode) =>
        `Your ReturnVault verification code is ${createCode()}.`,
    },
  },
});
