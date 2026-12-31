import { defineStorage } from "@aws-amplify/backend";

/**
 * Private receipt photos (Amazon S3). A signed-in person can reach only their
 * own folder, and visitors can reach nothing. The receipt reader's own access
 * is in custom/permissions.ts: declared here, it would make the storage and
 * function stacks depend on each other, and the publish would fail.
 */
export const storage = defineStorage({
  name: "receiptVault",
  access: (allow) => ({
    "receipts/{entity_id}/*": [
      allow.entity("identity").to(["read", "write", "delete"]),
    ],
  }),
});
