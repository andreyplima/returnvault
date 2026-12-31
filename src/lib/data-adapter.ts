import { generateClient } from "aws-amplify/data";
import { fetchAuthSession, getCurrentUser } from "aws-amplify/auth";
import { getUrl, remove, uploadData } from "aws-amplify/storage";
import type { Schema } from "../../amplify/data/resource";
import { buildDemoItems, DEFAULT_REMINDER_PREFS } from "./sample-data";
import type {
  ClaimLetterResult,
  ClaimType,
  ExtractedReceipt,
  ReminderLogEntry,
  ReminderPreference,
  RegistrationNeeded,
  RegistrationStatus,
  TrackedItem,
} from "./types";

const STORAGE_ITEMS_KEY = "returnvault:items:v1";
const STORAGE_PREFS_KEY = "returnvault:prefs:v1";
const STORAGE_LOGS_KEY = "returnvault:logs:v1";

export type BackendMode = "local" | "amplify";
export type CloudConnectionState =
  | "local"
  | "unconfigured"
  | "signed_out"
  | "connected";

let amplifyOutputsLoaded = false;

export function setAmplifyOutputsLoaded(loaded: boolean): void {
  amplifyOutputsLoaded = loaded;
}

export function isAmplifyOutputsLoaded(): boolean {
  return amplifyOutputsLoaded;
}

export function getBackendMode(): BackendMode {
  return process.env.NEXT_PUBLIC_BACKEND_MODE === "amplify"
    ? "amplify"
    : "local";
}

export async function detectCloudConnectionState(): Promise<{
  state: CloudConnectionState;
  email: string;
}> {
  if (getBackendMode() !== "amplify") {
    return { state: "local", email: "" };
  }
  if (!amplifyOutputsLoaded) {
    return { state: "unconfigured", email: "" };
  }
  try {
    await getCurrentUser();
    const session = await fetchAuthSession();
    const payload = session.tokens?.idToken?.payload;
    const emailClaim =
      typeof payload?.email === "string" ? payload.email.trim() : "";
    const emailVerified = payload?.email_verified === true;
    if (!emailVerified || !emailClaim.includes("@")) {
      return { state: "signed_out", email: "" };
    }
    return { state: "connected", email: emailClaim };
  } catch {
    return { state: "signed_out", email: "" };
  }
}

export interface StorageSaveResult {
  ok: boolean;
  error?: string;
}

export function loadLocalItems(
  storage: Pick<Storage, "getItem" | "setItem"> | null =
    typeof window !== "undefined" ? window.localStorage : null
): TrackedItem[] {
  if (!storage) return buildDemoItems();
  try {
    const raw = storage.getItem(STORAGE_ITEMS_KEY);
    if (!raw) {
      const seeded = buildDemoItems();
      try {
        storage.setItem(STORAGE_ITEMS_KEY, JSON.stringify(seeded));
      } catch {
        // ignore seed write error
      }
      return seeded;
    }
    const parsed = JSON.parse(raw) as TrackedItem[];
    return Array.isArray(parsed)
      ? upgradeDemoRegistrationStates(parsed)
      : buildDemoItems();
  } catch {
    return buildDemoItems();
  }
}

/**
 * Demo receipts saved before the warranty registration helper existed have no
 * registration fields. Fill them from the current demo seed so the demo shows
 * registration states. User receipts and demo receipts the user already touched
 * (any registration field set) are left alone.
 */
export function upgradeDemoRegistrationStates(
  items: TrackedItem[]
): TrackedItem[] {
  const seeds = new Map(buildDemoItems().map((d) => [d.id, d]));
  return items.map((item) => {
    const seed = seeds.get(item.id);
    if (!seed || !item.id.startsWith("demo-")) return item;
    const touched =
      item.registrationNeeded != null ||
      item.registrationStatus != null ||
      item.registrationDeadline != null ||
      item.serialNumber != null;
    if (touched) {
      // Older demo data did not store separate product-label details.
      if (item.labelData === undefined && seed.labelData && item.serialNumber === seed.serialNumber) {
        return { ...item, labelData: seed.labelData };
      }
      return item;
    }
    return {
      ...item,
      labelData: seed.labelData ?? null,
      serialNumber: seed.serialNumber ?? null,
      registrationNeeded: seed.registrationNeeded ?? null,
      registrationDeadline: seed.registrationDeadline ?? null,
      registrationUrl: seed.registrationUrl ?? null,
      registrationStatus: seed.registrationStatus ?? null,
      registeredOn: seed.registeredOn ?? null,
    };
  });
}

const NEEDED_VALUES: RegistrationNeeded[] = ["yes", "no", "unknown"];
const REG_STATUS_VALUES: RegistrationStatus[] = [
  "not_started",
  "registered",
  "not_needed",
];

function asNeeded(value: unknown): RegistrationNeeded | null {
  return NEEDED_VALUES.includes(value as RegistrationNeeded)
    ? (value as RegistrationNeeded)
    : null;
}

function asRegStatus(value: unknown): RegistrationStatus | null {
  return REG_STATUS_VALUES.includes(value as RegistrationStatus)
    ? (value as RegistrationStatus)
    : null;
}

function registrationFieldsForCloud(item: TrackedItem) {
  return {
    serialNumber: item.serialNumber || null,
    labelData: item.labelData || null,
    registrationNeeded: item.registrationNeeded ?? null,
    registrationDeadline: item.registrationDeadline || null,
    registrationUrl: item.registrationUrl || null,
    registrationStatus: item.registrationStatus ?? null,
    registeredOn: item.registeredOn || null,
  };
}

export function saveLocalItems(
  items: TrackedItem[],
  storage: Pick<Storage, "setItem"> | null =
    typeof window !== "undefined" ? window.localStorage : null
): StorageSaveResult {
  if (!storage) {
    return { ok: false, error: "Browser storage is unavailable." };
  }
  try {
    storage.setItem(STORAGE_ITEMS_KEY, JSON.stringify(items));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        "Browser storage quota is full. Remove a large receipt photo or sign in to AWS Amplify S3 Vault; your change was not saved.",
    };
  }
}

export function loadLocalPrefs(
  storage: Pick<Storage, "getItem"> | null =
    typeof window !== "undefined" ? window.localStorage : null
): ReminderPreference {
  if (!storage) return DEFAULT_REMINDER_PREFS;
  try {
    const raw = storage.getItem(STORAGE_PREFS_KEY);
    if (!raw) return DEFAULT_REMINDER_PREFS;
    return { ...DEFAULT_REMINDER_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_REMINDER_PREFS;
  }
}

export function saveLocalPrefs(
  prefs: ReminderPreference,
  storage: Pick<Storage, "setItem"> | null =
    typeof window !== "undefined" ? window.localStorage : null
): StorageSaveResult {
  if (!storage) {
    return { ok: false, error: "Browser storage is unavailable." };
  }
  try {
    storage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Could not persist reminder preferences (storage quota exceeded).",
    };
  }
}

export function loadLocalLogs(
  storage: Pick<Storage, "getItem"> | null =
    typeof window !== "undefined" ? window.localStorage : null
): ReminderLogEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ReminderLogEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalLogs(
  logs: ReminderLogEntry[],
  storage: Pick<Storage, "setItem"> | null =
    typeof window !== "undefined" ? window.localStorage : null
): StorageSaveResult {
  if (!storage) {
    return { ok: false, error: "Browser storage is unavailable." };
  }
  try {
    storage.setItem(STORAGE_LOGS_KEY, JSON.stringify(logs));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Could not persist reminder log (storage quota exceeded).",
    };
  }
}

export function resetDemoSamplesOnly(
  currentItems: TrackedItem[],
  storage: Pick<Storage, "setItem"> | null =
    typeof window !== "undefined" ? window.localStorage : null
): { ok: boolean; items: TrackedItem[]; error?: string } {
  const userItems = currentItems.filter((item) => !item.id.startsWith("demo-"));
  const merged = [...userItems, ...buildDemoItems()];
  const saved = saveLocalItems(merged, storage);
  return {
    ok: saved.ok,
    items: saved.ok ? merged : currentItems,
    error: saved.error,
  };
}

// --- Authenticated AWS Amplify Gen 2 Cloud Client Operations (Paginated + Atomic Cleanup) ---

function getAmplifyDataClient() {
  return generateClient<Schema>({ authMode: "userPool" });
}

export async function loadAmplifyCloudItems(): Promise<TrackedItem[]> {
  const client = getAmplifyDataClient();
  const rawRows: NonNullable<
    Awaited<ReturnType<typeof client.models.TrackedItem.list>>["data"]
  > = [];
  let nextToken: string | null | undefined;
  do {
    const page = await client.models.TrackedItem.list({
      limit: 200,
      ...(nextToken ? { nextToken } : {}),
    });
    if (page.data) rawRows.push(...page.data);
    nextToken = page.nextToken;
  } while (nextToken);

  const out: TrackedItem[] = [];
  for (const row of rawRows) {
    let resolvedUrl: string | null = null;
    if (row.receiptImagePath) {
      try {
        const signed = await getUrl({ path: row.receiptImagePath });
        resolvedUrl = signed.url.toString();
      } catch {
        resolvedUrl = null;
      }
    }
    out.push({
      id: row.id,
      storeName: row.storeName,
      orderNumber: row.orderNumber ?? "",
      itemName: row.itemName,
      category: row.category ?? "General",
      price: row.price,
      quantity: row.quantity ?? 1,
      purchaseDate: row.purchaseDate,
      returnWindowDays: row.returnWindowDays,
      returnDeadline: row.returnDeadline,
      warrantyMonths: row.warrantyMonths,
      warrantyEndDate: row.warrantyEndDate ?? null,
      status: (row.status as TrackedItem["status"]) ?? "ACTIVE",
      sourceType: row.receiptImagePath ? "photo" : "email",
      receiptImageUrl: resolvedUrl,
      receiptImagePath: row.receiptImagePath ?? undefined,
      receiptFileName: row.receiptImagePath
        ? row.receiptImagePath.split("/").pop() ?? null
        : null,
      notes: row.notes ?? "",
      createdAt: row.createdAt,
      serialNumber: row.serialNumber ?? null,
      labelData: row.labelData ?? null,
      registrationNeeded: asNeeded(row.registrationNeeded),
      registrationDeadline: row.registrationDeadline ?? null,
      registrationUrl: row.registrationUrl ?? null,
      registrationStatus: asRegStatus(row.registrationStatus),
      registeredOn: row.registeredOn ?? null,
    });
  }
  return out;
}

let prefSaveChain: Promise<unknown> = Promise.resolve();

async function getCurrentUserPrefKey(): Promise<string> {
  const session = await fetchAuthSession();
  const sub = session.tokens?.idToken?.payload?.sub;
  if (typeof sub !== "string" || !sub.trim()) {
    throw new Error("Authenticated Cognito user sub is required.");
  }
  return `pref:${sub.trim()}`;
}

export async function loadAmplifyCloudPrefs(
  verifiedEmail: string
): Promise<{ id: string | null; prefs: ReminderPreference }> {
  const client = getAmplifyDataClient();
  const prefId = await getCurrentUserPrefKey();
  const res = await client.models.ReminderPreference.get({ id: prefId });
  const row = res.data;
  if (!row) {
    return {
      id: prefId,
      prefs: { ...DEFAULT_REMINDER_PREFS, email: verifiedEmail },
    };
  }
  const rawCsv = row.leadDaysCsv ?? "7,3,1";
  const parsedLead = rawCsv
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x.length > 0)
    .map((x) => Number(x))
    .filter((n) => Number.isInteger(n) && n >= 0);
  return {
    id: row.id,
    prefs: {
      email: verifiedEmail,
      emailEnabled: row.emailEnabled !== false,
      inAppEnabled: row.inAppEnabled !== false,
      leadDays: parsedLead,
      warrantyNoticeDays: row.warrantyNoticeDays ?? 30,
      dismissedIds: [],
    },
  };
}

export async function saveAmplifyCloudPrefs(
  _existingId: string | null,
  verifiedEmail: string,
  prefs: ReminderPreference
): Promise<string> {
  // Capture the initiating owner's deterministic pref key upfront and abort if auth changed while queued
  const expectedPrefId = await getCurrentUserPrefKey();
  const snapshotLeadCsv = prefs.leadDays.join(",");
  const snapshotEmailEnabled = prefs.emailEnabled;
  const snapshotInAppEnabled = prefs.inAppEnabled;
  const snapshotWarrantyDays = prefs.warrantyNoticeDays;

  const run = async (): Promise<string> => {
    const activePrefId = await getCurrentUserPrefKey();
    if (activePrefId !== expectedPrefId) {
      throw new Error("Account changed before preference save executed.");
    }
    const client = getAmplifyDataClient();
    const payload = {
      id: expectedPrefId,
      email: verifiedEmail,
      emailEnabled: snapshotEmailEnabled,
      inAppEnabled: snapshotInAppEnabled,
      leadDaysCsv: snapshotLeadCsv,
      warrantyNoticeDays: snapshotWarrantyDays,
    };
    const existing = await client.models.ReminderPreference.get({
      id: expectedPrefId,
    });
    if (existing.data) {
      const upd = await client.models.ReminderPreference.update(payload);
      if (!upd.data) throw new Error("Could not update cloud reminder preferences.");
      return upd.data.id;
    }
    const created = await client.models.ReminderPreference.create(payload);
    if (!created.data) throw new Error("Could not create cloud reminder preferences.");
    return created.data.id;
  };
  const next = prefSaveChain.then(run, run);
  prefSaveChain = next.catch(() => {});
  return next;
}

export async function loadAmplifyCloudLogs(): Promise<ReminderLogEntry[]> {
  const client = getAmplifyDataClient();
  const out: ReminderLogEntry[] = [];
  let nextToken: string | null | undefined;
  do {
    const page = await client.models.ReminderLog.list({
      limit: 200,
      ...(nextToken ? { nextToken } : {}),
    });
    for (const row of page.data ?? []) {
      out.push({
        id: row.id,
        itemId: row.itemId,
        itemName: row.itemName,
        storeName: row.storeName,
        channel: (row.channel as ReminderLogEntry["channel"]) ?? "EMAIL_SES",
        recipient: row.recipient,
        subject: row.subject,
        bodyPreview: row.bodyPreview,
        sentAt: row.sentAt,
        status: row.status === "PREVIEW" ? "PREVIEW" : "SENT",
      });
    }
    nextToken = page.nextToken;
  } while (nextToken);
  return out.sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}

export async function uploadReceiptImageToAmplifyVault(
  dataUrl: string,
  fileName: string
): Promise<string> {
  const session = await fetchAuthSession();
  const identityId = session.identityId;
  if (!identityId) {
    throw new Error("Cognito identityId is required for private S3 vault upload.");
  }
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const s3Path = `receipts/${identityId}/${Date.now()}-${safeName}`;
  await uploadData({
    path: s3Path,
    data: blob,
    options: { contentType: blob.type || "image/jpeg" },
  }).result;
  return s3Path;
}

export async function saveItemsToAmplifyCloud(
  items: TrackedItem[],
  isEdit: boolean
): Promise<TrackedItem[]> {
  const client = getAmplifyDataClient();
  let uploadedS3Path: string | undefined;

  // Upload a shared receipt photo ONCE per batch only when no receiptImagePath exists yet
  const firstWithDataUrl = items.find(
    (it) => it.receiptImageUrl?.startsWith("data:") && !it.receiptImagePath
  );
  if (firstWithDataUrl?.receiptImageUrl) {
    uploadedS3Path = await uploadReceiptImageToAmplifyVault(
      firstWithDataUrl.receiptImageUrl,
      firstWithDataUrl.receiptFileName ?? "receipt.jpg"
    );
  }

  let resolvedUploadedUrl: string | null = null;
  if (uploadedS3Path) {
    try {
      const signed = await getUrl({ path: uploadedS3Path });
      resolvedUploadedUrl = signed.url.toString();
    } catch {
      resolvedUploadedUrl = null;
    }
  }

  const createdIds: string[] = [];
  const savedOut: TrackedItem[] = [];
  try {
    for (const item of items) {
      if (isEdit) {
        const upd = await client.models.TrackedItem.update({
          id: item.id,
          storeName: item.storeName,
          orderNumber: item.orderNumber || null,
          itemName: item.itemName,
          category: item.category,
          price: item.price,
          quantity: item.quantity,
          purchaseDate: item.purchaseDate,
          returnWindowDays: item.returnWindowDays,
          returnDeadline: item.returnDeadline,
          warrantyMonths: item.warrantyMonths,
          warrantyEndDate: item.warrantyEndDate,
          status: item.status,
          ...(uploadedS3Path ? { receiptImagePath: uploadedS3Path } : {}),
          notes: item.notes || null,
          ...registrationFieldsForCloud(item),
        });
        if (!upd.data) throw new Error("Amplify Data update failed.");
        savedOut.push({
          ...item,
          ...(uploadedS3Path
            ? {
                receiptImagePath: uploadedS3Path,
                receiptImageUrl: resolvedUploadedUrl,
              }
            : {}),
        });
      } else {
        const created = await client.models.TrackedItem.create({
          storeName: item.storeName,
          orderNumber: item.orderNumber || null,
          itemName: item.itemName,
          category: item.category,
          price: item.price,
          quantity: item.quantity,
          purchaseDate: item.purchaseDate,
          returnWindowDays: item.returnWindowDays,
          returnDeadline: item.returnDeadline,
          warrantyMonths: item.warrantyMonths,
          warrantyEndDate: item.warrantyEndDate,
          status: item.status,
          receiptImagePath: uploadedS3Path ?? null,
          notes: item.notes || null,
          ...registrationFieldsForCloud(item),
        });
        if (!created.data) throw new Error("Amplify Data create failed.");
        createdIds.push(created.data.id);
        savedOut.push({
          ...item,
          id: created.data.id,
          receiptImagePath: uploadedS3Path ?? item.receiptImagePath,
          ...(uploadedS3Path ? { receiptImageUrl: resolvedUploadedUrl } : {}),
        });
      }
    }
    return savedOut;
  } catch (err) {
    // Roll back any partially created records and orphaned S3 upload on failure
    for (const cid of createdIds) {
      await client.models.TrackedItem.delete({ id: cid }).catch(() => {});
    }
    if (uploadedS3Path) {
      await remove({ path: uploadedS3Path }).catch(() => {});
    }
    throw err;
  }
}

export async function updateAmplifyItemStatus(
  id: string,
  status: TrackedItem["status"]
): Promise<void> {
  const client = getAmplifyDataClient();
  const res = await client.models.TrackedItem.update({ id, status });
  if (!res.data) throw new Error("Failed to update item status in Amplify Data.");
}

export async function updateAmplifyItemRegistration(
  item: TrackedItem
): Promise<void> {
  const client = getAmplifyDataClient();
  const res = await client.models.TrackedItem.update({
    id: item.id,
    ...registrationFieldsForCloud(item),
  });
  if (!res.data) {
    throw new Error("Failed to update registration details in Amplify Data.");
  }
}

export async function deleteAmplifyItem(
  item: TrackedItem,
  allItems: TrackedItem[]
): Promise<void> {
  const client = getAmplifyDataClient();
  const shouldRemoveS3 =
    Boolean(item.receiptImagePath) &&
    !allItems.some(
      (other) =>
        other.id !== item.id && other.receiptImagePath === item.receiptImagePath
    );

  // Remove private S3 receipt object FIRST so a failed S3 delete never leaves an unreferenced orphan object
  if (shouldRemoveS3 && item.receiptImagePath) {
    await remove({ path: item.receiptImagePath });
  }

  const res = await client.models.TrackedItem.delete({ id: item.id });
  if (!res.data) throw new Error("Failed to delete item from Amplify Data.");
}

async function downscaleForCloud(dataUrl: string): Promise<Blob> {
  const original = await (await fetch(dataUrl)).blob();
  if (typeof document === "undefined") return original;
  const url = URL.createObjectURL(original);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not open receipt image."));
      el.src = url;
    });
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const supported = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(original.type);
    if (supported && w <= 1500 && h <= 1500 && original.size <= 4 * 1024 * 1024) {
      return original;
    }
    if (!w || !h) throw new Error("Receipt image is empty.");
    const scale = Math.min(1, 1500 / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not prepare receipt image.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Could not prepare receipt image."))),
        "image/jpeg",
        0.88
      )
    );
    canvas.width = 0;
    canvas.height = 0;
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function invokeAmplifyExtract(params: {
  sourceType: "photo" | "email";
  emailText?: string;
  imageBase64?: string;
  imageMimeType?: string;
  fileName?: string;
}): Promise<ExtractedReceipt> {
  const client = getAmplifyDataClient();
  let tempPath: string | undefined;
  let uploadFinished: Promise<unknown> | undefined;
  try {
    let idToken: string | undefined;
    if (params.sourceType === "photo") {
      if (!params.imageBase64?.startsWith("data:")) {
        throw new Error("No receipt image was provided.");
      }
      const session = await fetchAuthSession();
      if (!session.identityId || !session.tokens?.idToken) {
        throw new Error("Sign in to use cloud extraction.");
      }
      idToken = session.tokens.idToken.toString();
      const blob = await downscaleForCloud(params.imageBase64);
      const ext =
        blob.type === "image/png" ? "png" :
        blob.type === "image/webp" ? "webp" :
        blob.type === "image/gif" ? "gif" : "jpg";
      tempPath = "receipts/" + session.identityId + "/extract-" + crypto.randomUUID() + "." + ext;
      uploadFinished = uploadData({
        path: tempPath,
        data: blob,
        options: { contentType: blob.type || "image/jpeg" },
      }).result;
      await uploadFinished;
    }
    if (params.sourceType === "email" && (params.emailText?.length ?? 0) > 30_000) {
      throw new Error("Order email is too long.");
    }
    const res = await client.queries.extractReceipt({
      sourceType: params.sourceType,
      fileName: params.fileName,
      ...(params.sourceType === "email" ? { emailText: params.emailText } : {}),
      ...(tempPath ? { imagePath: tempPath, idToken } : {}),
    });
    if (!res.data) {
      throw new Error(res.errors?.[0]?.message || "Cloud extraction failed.");
    }
    const parsed = (
      typeof res.data === "string" ? JSON.parse(res.data) : res.data
    ) as ExtractedReceipt;
    const { withRegistrationSuggestions } = await import("./extractor");
    const normalized: ExtractedReceipt = {
      ...parsed,
      storeName: parsed.storeName ?? "",
      orderNumber: parsed.orderNumber ?? "",
      purchaseDate: parsed.purchaseDate ?? "",
      items: (parsed.items ?? []).map((item) => ({
        ...item,
        itemName: item.itemName ?? "",
        price: item.price ?? 0,
        quantity: item.quantity ?? 1,
        registrationUrl: item.registrationUrl ?? null,
      })),
    };
    return {
      ...withRegistrationSuggestions(normalized),
      extractionEngine: parsed.extractionEngine === "openai" ? "openai" : "bedrock",
      confidenceNote: parsed.confidenceNote || "Review the extracted fields before saving.",
    };
  } finally {
    if (tempPath) {
      await remove({ path: tempPath }).catch(() => {});
    }
  }
}

export async function invokeAmplifyDraftClaim(params: {
  claimType: ClaimType;
  storeName: string;
  orderNumber: string;
  itemName: string;
  price: number;
  quantity: number;
  purchaseDate: string;
  returnDeadline: string;
  warrantyEndDate: string | null;
  issueDescription: string;
  customerName: string;
  serialNumber?: string;
  supportUrl?: string;
}): Promise<ClaimLetterResult> {
  const client = getAmplifyDataClient();
  const res = await client.mutations.draftClaimLetter({
    claimType: params.claimType,
    storeName: params.storeName,
    orderNumber: params.orderNumber || undefined,
    itemName: params.itemName,
    price: params.price,
    quantity: params.quantity,
    purchaseDate: params.purchaseDate,
    returnDeadline: params.returnDeadline,
    warrantyEndDate: params.warrantyEndDate || undefined,
    issueDescription: params.issueDescription || undefined,
    customerName: params.customerName || undefined,
    serialNumber: params.serialNumber || undefined,
    supportUrl: params.supportUrl || undefined,
  });
  if (!res.data) {
    throw new Error(res.errors?.[0]?.message || "Amplify Bedrock claim draft failed.");
  }
  const parsed =
    typeof res.data === "string"
      ? (JSON.parse(res.data) as { subject: string; body: string; engine?: string })
      : (res.data as unknown as { subject: string; body: string; engine?: string });
  return {
    subject: parsed.subject,
    body: parsed.body,
    engine: parsed.engine === "openai" ? "openai" : "bedrock",
  };
}

export async function invokeAmplifySendReminder(params: {
  kind: "return" | "warranty" | "registration";
  itemId: string;
  itemName: string;
  storeName: string;
  price: number;
  returnDeadline: string;
  daysLeft: number;
  orderNumber?: string;
}): Promise<ReminderLogEntry> {
  const client = getAmplifyDataClient();
  const res = await client.mutations.sendReminderEmail({
    kind: params.kind,
    itemName: params.itemName,
    storeName: params.storeName,
    price: params.price,
    returnDeadline: params.returnDeadline,
    daysLeft: params.daysLeft,
    orderNumber: params.orderNumber || undefined,
  });
  if (!res.data) {
    throw new Error(res.errors?.[0]?.message || "Amplify SES reminder failed.");
  }
  const payload =
    typeof res.data === "string"
      ? (JSON.parse(res.data) as {
          messageId: string;
          recipient: string;
          subject: string;
          bodyPreview: string;
          sentAt: string;
        })
      : (res.data as unknown as {
          messageId: string;
          recipient: string;
          subject: string;
          bodyPreview: string;
          sentAt: string;
        });
  return {
    id: payload.messageId,
    itemId: params.itemId,
    itemName: params.itemName,
    storeName: params.storeName,
    channel: "EMAIL_SES",
    recipient: payload.recipient,
    subject: payload.subject,
    bodyPreview: payload.bodyPreview,
    sentAt: payload.sentAt,
    status: "SENT",
  };
}
