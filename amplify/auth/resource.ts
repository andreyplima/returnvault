import { defineAuth } from "@aws-amplify/backend";

/**
 * Sign-in with email and password (Amazon Cognito).
 * Cognito sends this one email for a new account and for a password reset.
 */
export const auth = defineAuth({
  loginWith: {
    email: {
      verificationEmailStyle: "CODE",
      verificationEmailSubject: "Your ReturnVault code",
      verificationEmailBody: (createCode) =>
        `Your ReturnVault code is ${createCode()}. Enter it in ReturnVault to confirm your email or choose a new password. If you did not ask for it, ignore this email.`,
    },
  },
});
