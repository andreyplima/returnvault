import { NextResponse } from "next/server";
import { composeClaimLetterLocally, type ClaimItemInput } from "@/lib/claim-writer";
import type { ClaimType } from "@/lib/types";

interface ClaimRequestBody {
  item: ClaimItemInput;
  claimType: ClaimType;
  issueDescription?: string;
  customerName?: string;
}

/**
 * Local sandbox claim-letter composer endpoint.
 * Never invokes AWS Bedrock from an unauthenticated Next.js HTTP route;
 * in Amplify mode, claim drafting runs strictly through the Cognito-authenticated
 * Amplify AppSync `draftClaimLetter` mutation.
 */
export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_BACKEND_MODE === "amplify") {
    return NextResponse.json(
      {
        error:
          "Unauthenticated HTTP claim drafting is disabled in Amplify mode. Sign in with Cognito to invoke Amplify Data draftClaimLetter.",
      },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as ClaimRequestBody;
    if (!body.item?.itemName || !body.item?.storeName) {
      return NextResponse.json(
        { error: "Missing tracked item details." },
        { status: 400 }
      );
    }

    const drafted = composeClaimLetterLocally({
      item: body.item,
      claimType: body.claimType ?? "return",
      issueDescription: body.issueDescription ?? "",
      customerName: body.customerName ?? "Jordan Demo",
    });

    return NextResponse.json(drafted);
  } catch {
    return NextResponse.json(
      { error: "Unable to draft claim letter." },
      { status: 400 }
    );
  }
}
