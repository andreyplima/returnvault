import { type ClientSchema, a, defineData } from "@aws-amplify/backend";
import { draftClaim } from "../functions/draft-claim/resource";
import { extractReceipt } from "../functions/extract-receipt/resource";
import { sendReminderEmail } from "../functions/send-reminder-email/resource";

/**
 * The database and API (Amazon DynamoDB and AWS AppSync). Each record belongs
 * to the person who saved it, and only that person can read or change it. The
 * three operations at the end need a signed-in person.
 *
 * Renaming or removing a model deletes its table and everything in it.
 */
const schema = a.schema({
  Receipt: a
    .model({
      storeName: a.string().required(),
      orderNumber: a.string(),
      purchaseDate: a.date().required(),
      totalAmount: a.float().required(),
      currency: a.string().default("USD"),
      sourceType: a.enum(["PHOTO", "EMAIL"]),
      receiptImagePath: a.string(),
      rawEmailExcerpt: a.string(),
      notes: a.string(),
      items: a.hasMany("TrackedItem", "receiptId"),
    })
    .authorization((allow) => [allow.owner()]),

  TrackedItem: a
    .model({
      receiptId: a.id(),
      receipt: a.belongsTo("Receipt", "receiptId"),
      storeName: a.string().required(),
      orderNumber: a.string(),
      itemName: a.string().required(),
      category: a.string().default("General"),
      price: a.float().required(),
      quantity: a.integer().default(1),
      purchaseDate: a.date().required(),
      returnWindowDays: a.integer().required(),
      returnDeadline: a.date().required(),
      warrantyMonths: a.integer().required(),
      warrantyEndDate: a.date(),
      status: a.enum(["ACTIVE", "RETURNED", "KEPT", "CLAIMED"]),
      receiptImagePath: a.string(),
      // The reminder steps already emailed, so none is sent twice.
      reminderSentDates: a.string().array(),
      notes: a.string(),
      // Warranty registration. All optional, so older records stay valid.
      serialNumber: a.string(),
      registrationNeeded: a.string(),
      registrationDeadline: a.date(),
      registrationUrl: a.string(),
      registrationStatus: a.string(),
      registeredOn: a.date(),
      labelData: a.string(),
    })
    .authorization((allow) => [allow.owner()]),

  ReminderPreference: a
    .model({
      id: a.id().required(),
      email: a.email().required(),
      emailEnabled: a.boolean().default(true),
      inAppEnabled: a.boolean().default(true),
      leadDaysCsv: a.string().default("7,3,1"),
      warrantyNoticeDays: a.integer().default(30),
    })
    .authorization((allow) => [allow.owner()]),

  RegistrationProfile: a
    .model({
      id: a.id().required(),
      phone: a.string(),
      address1: a.string(),
      address2: a.string(),
      city: a.string(),
      state: a.string(),
      postalCode: a.string(),
      country: a.string(),
      firstName: a.string(),
      lastName: a.string(),
    })
    .authorization((allow) => [allow.owner()]),

  ReminderLog: a
    .model({
      itemId: a.id().required(),
      itemName: a.string().required(),
      storeName: a.string().required(),
      channel: a.enum(["EMAIL_SES", "IN_APP"]),
      recipient: a.string().required(),
      subject: a.string().required(),
      bodyPreview: a.string().required(),
      sentAt: a.datetime().required(),
      status: a.enum(["SENT", "DISMISSED", "PREVIEW"]),
    })
    .authorization((allow) => [allow.owner()]),

  extractReceipt: a
    .query()
    .arguments({
      sourceType: a.string().required(),
      emailText: a.string(),
      imageBase64: a.string(),
      imageMimeType: a.string(),
      fileName: a.string(),
      imagePath: a.string(),
      idToken: a.string(),
      payload: a.string(),
      imagePaths: a.string().array(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(extractReceipt)),

  draftClaimLetter: a
    .mutation()
    .arguments({
      claimType: a.string().required(),
      storeName: a.string().required(),
      orderNumber: a.string(),
      itemName: a.string().required(),
      price: a.float().required(),
      quantity: a.integer(),
      purchaseDate: a.string().required(),
      returnDeadline: a.string().required(),
      warrantyEndDate: a.string(),
      issueDescription: a.string(),
      customerName: a.string(),
      serialNumber: a.string(),
      supportUrl: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(draftClaim)),

  sendReminderEmail: a
    .mutation()
    .arguments({
      kind: a.string(),
      itemName: a.string().required(),
      storeName: a.string().required(),
      price: a.float().required(),
      returnDeadline: a.string().required(),
      daysLeft: a.integer().required(),
      orderNumber: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(sendReminderEmail)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: { defaultAuthorizationMode: "userPool" },
});
