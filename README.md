# ReturnVault

**Never miss a return window or a warranty again.** Snap a receipt or paste an order email, and ReturnVault tracks each deadline, reminds you in time, and writes the return or warranty letter.

**Live app: https://main.dp6mtxk8pyqsq.amplifyapp.com**

You can try it without an account. The demo uses made-up purchases and keeps anything you add in your own browser.

Built with **AWS Amplify Gen 2** and **Next.js** for the AWS "Amplify Your Ideas" competition (`#daily-life-enhancement`).

![ReturnVault dashboard](docs/screenshots/dashboard-desktop.png)

## What it does

| Feature | Demo, no account | Signed in |
| --- | --- | --- |
| Read a receipt photo or order email | On your device (Tesseract and a text parser) | OpenAI through AWS Lambda, with the on-device reader as backup |
| Track return windows and warranties | Saved in this browser | Saved to your account (AppSync and DynamoDB) |
| Keep a copy of the receipt | This browser | Your private folder in Amazon S3 |
| Reminders | In the app | In the app. Email through Amazon SES is built, and paused in the live app |
| Return, warranty, and late-return letters | Free template | Free template, or "Write with AI" |
| Register a product for its warranty | Copy your details into a practice form | Finds the brand's official page and checks your filled form |

Every value read from a receipt can be edited, and missing values stay empty instead of being guessed.

| Add a receipt | Claim letter |
| --- | --- |
| ![Add a receipt](docs/screenshots/add-receipt-extract.png) | ![Claim letter](docs/screenshots/claim-letter.png) |

| Saved receipt | Reminders |
| --- | --- |
| ![Saved receipt](docs/screenshots/receipt-vault.png) | ![Reminders](docs/screenshots/reminders.png) |

| Phone | Registration helper on a phone |
| --- | --- |
| ![Phone dashboard](docs/screenshots/dashboard-mobile.png) | ![Registration helper](docs/screenshots/registration-card-mobile.png) |

## How it was built

ReturnVault was built with AI coding tools, including Grok, Gemini, and Claude Code, on AWS Amplify Gen 2. It happened in two steps:

1. The first version and the features added on December 30, 2026 were made without the **AWS Agent Toolkit Amplify skill** (`aws-amplify`).
2. On December 31, the skill guided a review and fixes ([log](docs/amplify-skill-review.md)). Then Claude Code rebuilt the whole backend in [`amplify/`](amplify/) with the skill, starting from its scaffold. The [build log](docs/amplify-skill-build-log.md) says which skill guidance led to what, and what was carried over.

```bash
aws agent-toolkit add-skill --skill-name aws-amplify
```

## AWS architecture

The backend is TypeScript in [`amplify/`](amplify/).

| Part | Service | File |
| --- | --- | --- |
| Sign-in and password reset | Amazon Cognito | [`auth/resource.ts`](amplify/auth/resource.ts) |
| Purchases, settings, reminder history | AWS AppSync and Amazon DynamoDB, owner-only access | [`data/resource.ts`](amplify/data/resource.ts) |
| Receipt photos | Amazon S3, private folder per person | [`storage/resource.ts`](amplify/storage/resource.ts) |
| Receipt, label, and form reading | AWS Lambda calling OpenAI | [`functions/extract-receipt/`](amplify/functions/extract-receipt/) |
| AI letters | AWS Lambda calling OpenAI | [`functions/draft-claim/`](amplify/functions/draft-claim/) |
| Scheduled reminder emails (paused in the live app) | Amazon EventBridge Scheduler, AWS Lambda, Amazon SES | [`functions/send-reminders/`](amplify/functions/send-reminders/) |
| A reminder email you ask for (paused in the live app) | AWS Lambda, Amazon SES | [`functions/send-reminder-email/`](amplify/functions/send-reminder-email/) |
| Daily limits | Amazon DynamoDB counter table | [`functions/shared/usage.ts`](amplify/functions/shared/usage.ts) |
| Website | AWS Amplify Hosting (static export) | [`scripts/deploy-static.sh`](scripts/deploy-static.sh) |

### AI

The AI features use the **OpenAI API**, called only from Lambda. The key is an Amplify secret stored in AWS Systems Manager Parameter Store. It is never in the website code or in this repository. An Amazon Bedrock fallback exists in the code and is off by default.

If the AI is unavailable or a limit is reached, receipts are read on the device and letters use the template.

### Daily limits

Each function counts a use in DynamoDB before it makes a paid call. If counting fails, the call is not made.

| | Per person, per day | Whole app, per day |
| --- | --- | --- |
| AI requests | 20 | 100 |
| Reminder emails sent on request | 5 | 50 |
| Scheduled reminder emails | 10 | 150 |

Limits reset at midnight US Eastern time. Change them on the Lambda functions with `USAGE_LIMIT_AI_USER`, `USAGE_LIMIT_AI_APP`, and the same names with `EMAIL` or `REMINDER`. The monthly budget set at OpenAI is the last safety net.

### Reminders

Reminders show in the app. **Email reminders are built but paused in the live app**, because sending to everyone needs a sender domain and Amazon SES production access. To turn them on, set `SES_FROM_EMAIL` when you publish the backend and `NEXT_PUBLIC_EMAIL_REMINDERS=on` when you publish the website.

When email is on, the reminder function runs at 8 AM US Eastern time, and again at noon to catch up on anything missed. Each reminder is sent once, only to the verified email of the account.

A new Amazon SES account is in a **sandbox**: it can send only to addresses you verified in SES. To email every user, request production access in the SES console.

### Account code emails

Sign-up and password codes come from Amazon Cognito's default sender. Leave `AUTH_FROM_EMAIL` unset so those emails keep using that default sender. The optional switch can send them through Amazon SES from another verified address, but only after SES production access is approved. In the SES sandbox, codes would reach verified addresses only, so nobody new could sign up.

### Registration links

ReturnVault uses its own list of official brand pages first, then a web search limited to the brand's website. A link is shared between users only when it is on a website from the built-in brand list, and it expires after 30 days. Your personal details are copied to your clipboard and are never put in a link.

## Run it on your computer

No AWS account is needed.

```bash
npm ci
npm run dev
```

Open http://localhost:3000.

```bash
npm run typecheck
npm test
npm run build
```

The bookmark that fills registration forms has its own browser test:

```bash
npm install --no-save playwright-core
npm run test:autofill
```

## Deploy

You need AWS credentials for the account that owns the Amplify app. Publish the backend first, because the website relies on it. Use Node.js 22. The first version of the backend was published with Node 20 and fails on 22. The rebuilt one was published to a temporary test copy with Node 22 on December 31, 2026.

1. Store the OpenAI key as an Amplify secret named `OPENAI_API_KEY`. For a personal test backend, run `npx ampx sandbox secret set OPENAI_API_KEY`.
2. Optional, for reminder emails: verify a sender address in Amazon SES.
3. Publish the backend. Add `SES_FROM_EMAIL=you@your-domain.example` only if you want reminder emails.
   ```bash
   CI=1 NEXT_PUBLIC_APP_URL=https://main.<amplify-app-id>.amplifyapp.com \
     npx ampx pipeline-deploy --branch main --app-id <amplify-app-id> --outputs-out-dir .
   ```
4. Publish the website.
   ```bash
   APP_ID=<amplify-app-id> scripts/deploy-static.sh
   ```

[`amplify.yml`](amplify.yml) is there for anyone who prefers to connect the repository to Amplify Hosting. In that case set `NEXT_PUBLIC_BACKEND_MODE=amplify` in the Amplify console, plus `SES_FROM_EMAIL` if you want reminder emails.

### Settings

See [`config/env.sample.txt`](config/env.sample.txt). Never commit keys or `.env` files.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_BACKEND_MODE` | `local` | `amplify` connects the website to the AWS backend |
| `OPENAI_API_KEY` | none | Amplify secret, read only by the AI functions |
| `OPENAI_MODEL` | `gpt-6.2-sol` | Model for receipts, labels, forms, and letters |
| `OPENAI_FALLBACK_MODEL` | `gpt-6.1-terra` | Used if the main model rejects a request |
| `BEDROCK_FALLBACK_ENABLED`, `BEDROCK_MODEL_ID` | `false`, none | Optional Bedrock fallback |
| `SES_FROM_EMAIL` | not set | Verified sender for reminder emails. Without it they are paused |
| `NEXT_PUBLIC_EMAIL_REMINDERS` | not set | `on` shows email reminders in the app |
| `AUTH_FROM_EMAIL` | not set | Sender for sign-up and password codes. Set it only after SES production access is approved |
| `NEXT_PUBLIC_APP_URL` | the live app | Link inside reminder emails |
| `REMINDER_DEFAULT_LEAD_DAYS` | `7,3,1` | Default reminder days |
| `AI_RESERVED_CONCURRENCY` | not set | Caps how many copies of each AI function run at once. Leave it unset on a new AWS account: many allow only 10 in total, and the deploy would fail |

## Project layout

```text
amplify/                 Backend: auth, data, storage, and four Lambda functions
src/app/                 Pages
src/components/          Dashboard, demo intro, sign-in, and side panels
src/lib/                 Dates, store policies, on-device readers, sample data, tests
public/sample-receipts/  Made-up receipts for the demo
scripts/                 Static deploy and the autofill test
```

Store and product names in the demo are made up. Store return policies and the list of brand registration pages name real companies only so the app can recognize them. ReturnVault is not affiliated with them.

## License

MIT. See [`LICENSE`](LICENSE).
