import { z } from "zod";
import { timestampSchema, workspaceIdSchema } from "../ids";
import { personNameSchema, secretTokenSchema } from "../accounts/credentials";
import { workspaceNameSchema } from "../accounts/accountRequests";

export const publicKeySchema = z.base64().min(16).max(1000);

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
  moving: z
    .strictObject({ id: workspaceIdSchema, name: workspaceNameSchema })
    .optional(),
  joining: z
    .strictObject({ has: z.array(workspaceIdSchema).max(1000) })
    .optional(),
});

export const pairingStartedSchema = z.strictObject({
  pairingId: secretTokenSchema,
  code: pairingCodeSchema,
  expiresAt: timestampSchema,
});

export const pairingPreviewSchema = z.strictObject({
  name: runtimeNameSchema,
  expiresAt: timestampSchema,
  moving: z.string().min(1).nullable(),
  several: z.boolean(),
  workspaces: z.array(
    z.strictObject({
      id: workspaceIdSchema,
      name: z.string().min(1),
      private: z.boolean(),
      reconnects: runtimeNameSchema.nullable(),
    }),
  ),
});

export const pairingCodeRequestSchema = z.strictObject({
  code: pairingCodeSchema,
});

export const pairingApproveRequestSchema = z.strictObject({
  code: pairingCodeSchema,
  workspaceIds: z.array(workspaceIdSchema).max(1000),
});

export const pairingApprovedSchema = z.strictObject({
  workspaceIds: z.array(workspaceIdSchema),
});

const pairedWith = {
  runtimeId: z.uuid(),
  token: secretTokenSchema,
  workspaceId: workspaceIdSchema,
  workspaceName: z.string().min(1),
  owner: personNameSchema,
};

export const pairingStateSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("waiting") }),
  z.strictObject({ state: z.literal("expired") }),
  z.strictObject({
    state: z.literal("moving"),
    token: secretTokenSchema,
  }),
  z.strictObject({ state: z.literal("approved"), ...pairedWith }),
  z.strictObject({
    state: z.literal("joined"),
    computers: z.array(z.strictObject(pairedWith)).min(1),
  }),
]);

export const movedWorkspaceSchema = z.strictObject(pairedWith);

export type PairingStartRequest = z.infer<typeof pairingStartRequestSchema>;
export type PairingStarted = z.infer<typeof pairingStartedSchema>;
export type PairingPreview = z.infer<typeof pairingPreviewSchema>;
export type PairingCodeRequest = z.infer<typeof pairingCodeRequestSchema>;
export type PairingApproveRequest = z.infer<typeof pairingApproveRequestSchema>;
export type PairingApproved = z.infer<typeof pairingApprovedSchema>;
export type PairingState = z.infer<typeof pairingStateSchema>;
export type MovedWorkspace = z.infer<typeof movedWorkspaceSchema>;
