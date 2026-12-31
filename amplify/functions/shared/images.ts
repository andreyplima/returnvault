import { CognitoIdentityClient, GetIdCommand } from "@aws-sdk/client-cognito-identity";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import type { PreparedImage } from "./ai-types";
import { MAX_IMAGE_BYTES, detectType, prepareImage } from "./image-resize";
import { AWS_REGION, settings } from "./settings";

export { prepareImage };

const MAX_INLINE_BYTES = 4 * 1024 * 1024;
const MAX_TOKEN_LENGTH = 12_000;
const NOT_YOURS = "You do not have access to this receipt image.";

const s3 = new S3Client({ region: AWS_REGION, maxAttempts: 2 });
const cognito = new CognitoIdentityClient({ region: AWS_REGION, maxAttempts: 2 });

export interface ImageArguments {
  imagePath?: string | null;
  idToken?: string | null;
  imageBase64?: string | null;
  imageMimeType?: string | null;
}

export interface ImageEvent {
  arguments: ImageArguments;
  identity?: { sub?: string; cognitoIdentityId?: string } | null;
  typeName?: string;
}

/** Accepts receipts/{identity id}/{file name} and nothing else. */
export function parseReceiptPath(path: string): { identityId: string } {
  const [folder, identityId, file, ...rest] = path.split("/");
  const valid =
    folder === "receipts" &&
    /^[a-z0-9-]+:[a-zA-Z0-9-]+$/.test(identityId ?? "") &&
    /^[a-zA-Z0-9._-]+$/.test(file ?? "") &&
    file !== "." &&
    file !== ".." &&
    rest.length === 0;
  if (!valid) throw new Error("Invalid receipt image path.");
  return { identityId };
}

function readClaims(token: string): { sub?: string; token_use?: string } {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid sign-in token.");
  }
}

/**
 * Makes sure the photo is in the caller's own folder. The function can read
 * every receipt photo, so this check is what keeps people out of each other's.
 */
export async function authorizePath(event: ImageEvent, path: string): Promise<void> {
  const { identityId } = parseReceiptPath(path);
  // AppSync always sends typeName and the caller. Without both, this is a direct
  // call to the function, which AWS permissions already control.
  if (!event.typeName && !event.identity) return;

  if (event.identity?.cognitoIdentityId) {
    if (event.identity.cognitoIdentityId !== identityId) throw new Error(NOT_YOURS);
    return;
  }

  const sub = event.identity?.sub;
  const token = event.arguments.idToken;
  const userPoolId = settings.authUserPoolId();
  const identityPoolId = settings.identityPoolId();
  if (!sub || !token || !userPoolId || !identityPoolId || token.length > MAX_TOKEN_LENGTH) {
    throw new Error("Sign in to extract a receipt from storage.");
  }
  // Reading the claims only ties the token to the signed-in caller. Cognito
  // checks that the token is real when it turns it into a folder id below.
  const claims = readClaims(token);
  if (claims.sub !== sub || claims.token_use !== "id") throw new Error(NOT_YOURS);
  const { IdentityId } = await cognito.send(
    new GetIdCommand({
      IdentityPoolId: identityPoolId,
      Logins: { [`cognito-idp.${AWS_REGION}.amazonaws.com/${userPoolId}`]: token },
    }),
    { abortSignal: AbortSignal.timeout(4000) }
  );
  if (IdentityId !== identityId) throw new Error(NOT_YOURS);
}

function bucketName(): string {
  const name = settings.bucket();
  if (!name) throw new Error("Receipt storage is not configured.");
  return name;
}

async function readPhoto(key: string): Promise<Buffer> {
  const { Body, ContentLength } = await s3.send(
    new GetObjectCommand({ Bucket: bucketName(), Key: key }),
    { abortSignal: AbortSignal.timeout(5000) }
  );
  if (!Body) throw new Error("Receipt image is empty.");
  const stop = (): never => {
    (Body as { destroy?: () => void }).destroy?.();
    throw new Error("Receipt image is too large.");
  };
  if ((ContentLength ?? 0) > MAX_IMAGE_BYTES) stop();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of Body as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_IMAGE_BYTES) stop();
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function decodeInlinePhoto(imageBase64: string): Buffer {
  if (imageBase64.length > Math.ceil((MAX_INLINE_BYTES * 4) / 3) + 100) {
    throw new Error("Receipt image is too large.");
  }
  const encoded = imageBase64.replace(/^data:image\/[^,]*;base64,/, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error("Invalid receipt image.");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > MAX_INLINE_BYTES) throw new Error("Receipt image is too large.");
  detectType(bytes);
  return bytes;
}

/** Older clients send the photo itself. It is kept in S3 only while it is read. */
async function loadInlinePhoto(imageBase64: string): Promise<PreparedImage> {
  const target = { Bucket: bucketName(), Key: `extraction-temp/${randomUUID()}` };
  const bytes = decodeInlinePhoto(imageBase64);
  try {
    await s3.send(new PutObjectCommand({ ...target, Body: bytes }), {
      abortSignal: AbortSignal.timeout(5000),
    });
    return prepareImage(await readPhoto(target.Key));
  } finally {
    await s3
      .send(new DeleteObjectCommand(target), { abortSignal: AbortSignal.timeout(2000) })
      .catch(() => {});
  }
}

export async function loadReceiptImage(event: ImageEvent): Promise<PreparedImage> {
  const { imagePath, imageBase64 } = event.arguments;
  if (imagePath) {
    await authorizePath(event, imagePath);
    return prepareImage(await readPhoto(imagePath));
  }
  if (!imageBase64) throw new Error("No receipt image was provided.");
  return loadInlinePhoto(imageBase64);
}
