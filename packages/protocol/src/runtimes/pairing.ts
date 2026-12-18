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
  workspaceId: workspaceIdSchema.nullable(),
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
]);

export const moveFinishRequestSchema = z.strictObject({
  connect: z.boolean(),
});

export const movedWorkspaceSchema = z.strictObject({
  workspaceId: workspaceIdSchema,
  workspaceName: z.string().min(1),
  computer: z.strictObject(pairedWith).nullable(),
});

export type PairingStartRequest = z.infer<typeof pairingStartRequestSchema>;
export type PairingStarted = z.infer<typeof pairingStartedSchema>;
export type PairingPreview = z.infer<typeof pairingPreviewSchema>;
export type PairingCodeRequest = z.infer<typeof pairingCodeRequestSchema>;
export type PairingApproveRequest = z.infer<typeof pairingApproveRequestSchema>;
export type PairingState = z.infer<typeof pairingStateSchema>;
export type MovedWorkspace = z.infer<typeof movedWorkspaceSchema>;
