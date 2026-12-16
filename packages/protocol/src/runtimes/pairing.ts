import { z } from "zod";
import { runtimeIdSchema, timestampSchema, workspaceIdSchema } from "../ids";
import { personNameSchema, secretTokenSchema } from "../accounts/credentials";

export const publicKeySchema = z.base64().min(16).max(1000);

export const sealedSchema = z.strictObject({
  key: publicKeySchema,
  iv: z.base64().length(16),
  data: z.base64().min(1).max(20_000),
});

export const pairingCodeSchema = z
  .string()
  .regex(
    /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/,
    "pairing codes are two groups of four Crockford base32 characters",
  );

const runtimeNameSchema = z.string().trim().min(1).max(200);

export const pairingStartRequestSchema = z.strictObject({
  name: runtimeNameSchema,
  publicKey: publicKeySchema,
});

export const pairingStartedSchema = z.strictObject({
  pairingId: secretTokenSchema,
  code: pairingCodeSchema,
  expiresAt: timestampSchema,
});

export const pairingPreviewSchema = z.strictObject({
  name: runtimeNameSchema,
  expiresAt: timestampSchema,
  workspaces: z.array(
    z.strictObject({
      id: workspaceIdSchema,
      name: z.string().min(1),
      private: z.boolean(),
    }),
  ),
});

export const pairingCodeRequestSchema = z.strictObject({
  code: pairingCodeSchema,
});

export const pairingApproveRequestSchema = z.strictObject({
  code: pairingCodeSchema,
  workspaceId: workspaceIdSchema,
});

export const pairingStateSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("waiting") }),
  z.strictObject({ state: z.literal("expired") }),
  z.strictObject({
    state: z.literal("approved"),
    runtimeId: runtimeIdSchema,
    token: secretTokenSchema,
    workspaceId: workspaceIdSchema,
    workspaceName: z.string().min(1),
    owner: personNameSchema,
  }),
]);

export const signInStepSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("open"),
    url: z.url({ protocol: /^https?$/ }).max(4096),
    prompt: z.string().min(1).max(2000),
  }),
  z.strictObject({
    kind: z.literal("enter"),
    url: z
      .url({ protocol: /^https?$/ })
      .max(4096)
      .nullable(),
    prompt: z.string().min(1).max(2000),
  }),
  z.strictObject({ kind: z.literal("done") }),
  z.strictObject({
    kind: z.literal("failed"),
    error: z.string().min(1).max(2000),
  }),
]);

export type Sealed = z.infer<typeof sealedSchema>;
export type PairingStartRequest = z.infer<typeof pairingStartRequestSchema>;
export type PairingStarted = z.infer<typeof pairingStartedSchema>;
export type PairingPreview = z.infer<typeof pairingPreviewSchema>;
export type PairingCodeRequest = z.infer<typeof pairingCodeRequestSchema>;
export type PairingApproveRequest = z.infer<typeof pairingApproveRequestSchema>;
export type PairingState = z.infer<typeof pairingStateSchema>;
export type SignInStep = z.infer<typeof signInStepSchema>;
