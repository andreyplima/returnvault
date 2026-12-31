# Amplify skill review

This is the record of the pre-submission review of the ReturnVault backend with the AWS Amplify skill (`amplify-workflow`, from the AWS Amplify plugin).

ReturnVault was first built with AI coding tools in Amplify Gen 2. This review happened before submission. It did not rebuild the app.

## What was checked

- **Project shape.** `amplify/` and `src/` are siblings, the backend is Gen 2 (`amplify/backend.ts` plus `@aws-amplify/backend`), and `amplify_outputs.json` is gitignored and not committed.
- **Auth.** `defineAuth` uses email and password with a verification code. Guest access is enabled by default on the Cognito identity pool.
- **Data.** `Receipt`, `TrackedItem`, `ReminderPreference`, `RegistrationProfile`, and `ReminderLog` use `allow.owner()`. The custom operations `extractReceipt`, `draftClaimLetter`, and `sendReminderEmail` use `allow.authenticated()`. The default authorization mode is `userPool`. `Schema` is exported as `ClientSchema`. The receipt relationship uses `a.id()` and declares both sides.
- **Storage.** Receipt images use `receipts/{entity_id}/*` with `allow.entity("identity")`, so each signed-in user can only reach their own folder. The extract function also checks that an image path belongs to the caller before reading it.
- **Functions.** `extractReceipt` and `draftClaim` read the OpenAI key through `secret("OPENAI_API_KEY")`. Timeouts and memory are set explicitly. `sendReminders` is grouped in the data stack to avoid a circular dependency, and it stays paused when `SES_FROM_EMAIL` is unset.
- **IAM.** S3 access for `extractReceipt` is limited to `receipts/*`, `extraction-temp/*`, and `registration-url-cache/*`. The usage-counter table grants only `dynamodb:UpdateItem`. The reminder function can read the tables it needs and call `cognito-idp:AdminGetUser` on this user pool.
- **Frontend.** The Next.js client configures Amplify with `{ ssr: true }` after loading the generated outputs.
- **Email sender.** `AUTH_FROM_EMAIL` is optional and unset, so account codes use Cognito's default sender. Nothing in the code, README, or sample config sets or suggests a personal domain as the sender.

## What changed

- Turned off unauthenticated identities on the Cognito identity pool in `amplify/backend.ts`. The app does not use guest access.
- Replaced `resources: ["*"]` on the reminder function's SES permission with SES identities in this account and region. Reminder emails remain paused while `SES_FROM_EMAIL` is unset.
- Corrected the README so it says the app was first built with AI coding tools in Amplify Gen 2, then reviewed and hardened with the Amplify skill.

## Left unchanged

- Bedrock invoke permissions stay on the AI functions. The Bedrock fallback is off unless `BEDROCK_FALLBACK_ENABLED` is true, and removing the permission would make enabling it later a separate IAM change.
- No security headers were added in `amplify.yml`. The live site is published with the manual static deploy script, which does not apply that file.
- No deploy was run in this pass, because the AWS login session on the build machine had expired.
