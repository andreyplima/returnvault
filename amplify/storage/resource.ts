import { defineStorage } from "@aws-amplify/backend";

/**
 * Amazon S3 permanent receipt image vault (Amplify Gen 2).
 * Thermal receipts fade in months; S3 keeps private owner-scoped copies indefinitely.
 * Fits AWS S3 free tier (5 GB standard storage, 20,000 GET, 2,000 PUT).
 */
export const storage = defineStorage({
  name: "receiptVault",
  access: (allow) => ({
    "receipts/{entity_id}/*": [
      allow.entity("identity").to(["read", "write", "delete"]),
    ],
  }),
});
