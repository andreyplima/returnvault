# ReturnVault (`return-tracker`)

**ReturnVault** is a return-window and warranty tracker built with **AWS Amplify Gen 2** and **Next.js App Router** for the **AWS Amplify "Amplify Your Ideas" Hackathon** (`#daily-life-enhancement`, deadline Jan 15, 2027 11:59 PM PT).

Snap a receipt photo or paste an order confirmation email. ReturnVault extracts the store, items, prices, and purchase date, suggests return windows and warranty lengths (all editable), stores the receipt image so thermal paper never fades, tracks exactly how many dollars are still returnable today, alerts you before deadlines close (in-app or via Amazon SES), and drafts one-click return or warranty claim letters.

## Features

1. **Receipt Photo Upload & Order Email Extraction (Editable)**: Snap or upload a receipt photo (mobile camera supported) or paste an order confirmation email. Amazon Bedrock (or the built-in offline parser in local demo mode) extracts store name, order number, purchase date, itemized prices, suggested return window, and suggested warranty length. Every field stays editable before and after saving.
2. **Permanent Unfaded Receipt Vault**: Thermal store receipts fade within months. ReturnVault archives private, owner-scoped receipt copies in **Amazon S3 (Amplify Storage)** with a zoomable lightbox viewer and one-click download.
3. **Returnable Balance Ledger & Countdown Dashboard**: Shows **`$X` still returnable today**, closing-soon risk within 7 days, active warranty totals, vaulted receipt counts, per-item color-coded return countdown bars, and warranty end dates.
4. **Return Deadline Reminders (Amazon SES + In-App)**: In-app alerts for approaching return windows and expiring warranties, plus a daily EventBridge-scheduled **Amazon SES** Lambda reminder function and on-demand email dispatch/preview.
5. **Warranty Registration Helper**: Many products ask you to register them for the warranty, and it is easy to forget. Each purchase tracks whether registration is needed (yes / no / unknown), an optional registration deadline, the registration page, the status (not started / registered / not needed), the registered-on date, and the model/serial number. The dashboard shows a **Register warranties** count and filter. Opening a receipt shows a **Register warranty** card with the deadline countdown, an **Open registration page** button (a verified official brand page from a curated table, or a "Search registration page" web search when no verified page is known), and a **Copy details** panel with one-tap copy for owner name, email, product, model/serial number, store, purchase date, price, and order number, plus **Copy all** and a link to the receipt image. **Mark as registered** stores the date; **Not needed** hides the item from the list. Registration reminders appear in-app and in the scheduled Amazon SES emails: the same lead days before a saved deadline, or 3 days after purchase and then weekly up to 4 times when no deadline is saved. The brand table works without Amazon Bedrock; when Bedrock is available, receipt extraction can also flag registration. Some brands require or recommend registration; requirements vary, so always check the brand's page.
6. **One-Click AI Claim & Return Letter Generator**: Generates concise, ready-to-send **Return Request**, **Warranty Claim**, or **Courtesy Late-Return Exception** emails quoting exact order numbers, purchase dates, item amounts, and policy deadlines. Copy to clipboard, open in your mail client (`mailto:`), or download as `.txt`.

## Screenshots

| Desktop Dashboard | Mobile Dashboard (`390×844`) |
| --- | --- |
| ![ReturnVault Desktop Dashboard](docs/screenshots/dashboard-desktop.png) | ![ReturnVault Mobile Dashboard](docs/screenshots/dashboard-mobile.png) |

| Receipt Extraction (Photo / Email) | Permanent Unfaded Receipt Vault |
| --- | --- |
| ![Add Receipt & AI Extraction](docs/screenshots/add-receipt-extract.png) | ![Receipt Vault Lightbox](docs/screenshots/receipt-vault.png) |

| One-Click Claim Letter | Deadline Reminders & Amazon SES Preview |
| --- | --- |
| ![Claim Letter Generator](docs/screenshots/claim-letter.png) | ![Reminders & SES Email Log](docs/screenshots/reminders-ses.png) |

| Warranty Registration Helper (Dashboard) | Register Warranty Card (Mobile `390×844`) |
| --- | --- |
| ![Register warranties count and filter on the dashboard](docs/screenshots/registration-dashboard-desktop.png) | ![Register warranty card with copy details](docs/screenshots/registration-card-mobile.png) |

## AWS Amplify Gen 2 Architecture (Free-Tier Friendly)

All backend resources are defined as TypeScript code in [`amplify/`](amplify/):

| Resource | File | AWS Service | Free-Tier Fit |
| --- | --- | --- | --- |
| Authentication | [`amplify/auth/resource.ts`](amplify/auth/resource.ts) | Amazon Cognito (email code sign-in) | 10,000 MAUs free |
| Data & API | [`amplify/data/resource.ts`](amplify/data/resource.ts) | AWS AppSync + Amazon DynamoDB (`owner()` auth) | 25 GB DynamoDB always free + AppSync free tier |
| Receipt Vault | [`amplify/storage/resource.ts`](amplify/storage/resource.ts) | Amazon S3 (`receipts/{entity_id}/*`) | 5 GB standard storage free |
| AI Extraction | [`amplify/functions/extract-receipt/`](amplify/functions/extract-receipt/resource.ts) | AWS Lambda + Amazon Bedrock Converse (`amazon.nova-lite`) | 1M Lambda requests/mo free; pay-per-token Bedrock usage (verify current AWS Bedrock regional pricing) |
| Claim Writer | [`amplify/functions/draft-claim/`](amplify/functions/draft-claim/resource.ts) | AWS Lambda + Amazon Bedrock Converse | 1M Lambda requests/mo free |
| Reminders | [`amplify/functions/send-reminders/`](amplify/functions/send-reminders/resource.ts) | AWS Lambda (`schedule: "every day"`) + Amazon SES | EventBridge + Lambda + SES free tier |
| Hosting CI/CD | [`amplify.yml`](amplify.yml) | AWS Amplify Hosting (Next.js SSR) | 1,000 build mins & 15 GB served/mo free |

## Quick Start (Local Sandbox Mode — No AWS Account Needed)

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

In default **local mode** (`NEXT_PUBLIC_BACKEND_MODE=local`):
- Pre-loads **6 synthetic fake demo receipts** (zero real personal data) with live relative countdowns (2 days left critical, 5 days left urgent, 16 days left safe, 66 days left safe, closed-return active warranty, and returned).
- Demo registration states: Sony headphones need registration (due in 3 days), Breville espresso machine is registered, Apple Watch is marked not needed, and the DeWalt drill needs registration with no deadline saved.
- Includes one-click **"Try sample Target receipt"** (photo scan extraction) and **"Paste sample Amazon email"** (email extraction) inside **Add receipt**.
- Stores edits and uploaded receipts in browser `localStorage` and generates full Amazon SES email previews locally without touching any AWS account.

### Verify Build & Tests

```bash
npm run typecheck
npm test
npm run build
```

## Environment Variables

Do **not** commit credentials or environment files to git. See [`config/env.sample.txt`](config/env.sample.txt) for the full template.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_BACKEND_MODE` | `local` | Set to `amplify` when connecting to a live AWS Amplify Gen 2 backend |
| `AWS_REGION` | `us-east-1` | AWS region for Bedrock and Amazon SES |
| `BEDROCK_MODEL_ID` | `us.amazon.nova-lite-v1:0` | Multimodal Bedrock model ID for receipt OCR & claim letter drafting |
| `SES_FROM_EMAIL` | `reminders@example.com` | Verified Amazon SES sender address |
| `REMINDER_DEFAULT_LEAD_DAYS` | `7,3,1` | Default reminder lead days before return window expiration |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public Amplify URL linked in SES reminder emails |

## Deploying to AWS Amplify (When Ready)

1. Install and enable the **AWS Agent Toolkit Amplify skill** (required for hackathon verification):
   ```bash
   aws agent-toolkit add-skill --skill-name aws-amplify
   # or: npx -y skills add awslabs/agent-plugins --skill aws-amplify
   ```
2. Verify a sender email in **Amazon SES** and confirm Bedrock model access (`us.amazon.nova-lite-v1:0`) in your target region.
3. Test your cloud sandbox locally:
   ```bash
   npx ampx sandbox
   ```
4. Push to a public GitHub repository (once approved), connect the repository in the **AWS Amplify Console**, configure environment variables from [`config/env.sample.txt`](config/env.sample.txt) (setting `NEXT_PUBLIC_BACKEND_MODE=amplify`), and deploy via [`amplify.yml`](amplify.yml).

## Project Structure

```text
amplify/
  backend.ts                         # Backend wiring & least-privilege Bedrock/SES IAM policies
  auth/resource.ts                   # Amazon Cognito email auth
  data/resource.ts                   # AppSync/DynamoDB models & custom Lambda operations
  storage/resource.ts                # S3 private receipt vault
  functions/
    extract-receipt/                 # Multimodal Bedrock receipt/email extraction Lambda
    draft-claim/                     # Bedrock return/warranty claim letter Lambda
    send-reminders/                  # Daily scheduled + on-demand Amazon SES reminder Lambda
config/
  env.sample.txt                     # Environment variable reference (no .env files committed)
public/sample-receipts/              # 7 synthetic fake archival SVG receipts for local demos
src/
  app/
    page.tsx                         # Main dashboard entry
    api/{extract,claim,reminders/send}/route.ts
  components/                        # Dashboard, AddReceiptDrawer, ReceiptVaultModal, ClaimLetterDrawer, RemindersDrawer, SettingsDrawer
  lib/                               # Deterministic date/ledger math, retailer policies, local parser/composer, demo seed data, tests
DESIGN.md                            # Archival Ledger design system tokens & motion rules
LICENSE                              # MIT License
```

## License

MIT — see [`LICENSE`](LICENSE).
