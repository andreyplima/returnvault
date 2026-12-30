import { NextResponse } from "next/server";
import {
  parseOrderEmailLocally,
  parseReceiptPhotoLocally,
  withRegistrationSuggestions,
} from "@/lib/extractor";

interface ExtractRequestBody {
  sourceType: "photo" | "email";
  emailText?: string;
  fileName?: string;
  isSampleDemo?: boolean;
}

/**
 * Local sandbox receipt/email parser endpoint.
 * Never invokes AWS Bedrock without Cognito authentication: in Amplify cloud mode,
 * extraction runs exclusively through the Cognito-authenticated Amplify AppSync
 * `extractReceipt` query (`amplify/data/resource.ts`).
 */
export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_BACKEND_MODE === "amplify") {
    return NextResponse.json(
      {
        error:
          "Unauthenticated HTTP extraction is disabled in Amplify mode. Sign in with Cognito to invoke Amplify Data extractReceipt.",
      },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as ExtractRequestBody;

    if (body.sourceType !== "photo" && body.sourceType !== "email") {
      return NextResponse.json(
        { error: "sourceType must be 'photo' or 'email'." },
        { status: 400 }
      );
    }

    if (body.sourceType === "email" && !body.emailText?.trim()) {
      return NextResponse.json(
        { error: "Paste an order confirmation email first." },
        { status: 400 }
      );
    }

    const result =
      body.sourceType === "photo"
        ? parseReceiptPhotoLocally(
            body.fileName ?? "receipt-photo.jpg",
            Boolean(body.isSampleDemo)
          )
        : parseOrderEmailLocally(body.emailText ?? "");

    return NextResponse.json(withRegistrationSuggestions(result));
  } catch {
    return NextResponse.json(
      { error: "Unable to parse receipt payload." },
      { status: 400 }
    );
  }
}
