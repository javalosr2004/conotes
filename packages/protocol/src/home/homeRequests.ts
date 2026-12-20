import { z } from "zod";
import { runtimeIdSchema, timestampSchema, workspaceIdSchema } from "../ids";
import { personNameSchema } from "../accounts/credentials";
import { workspaceNameSchema } from "../accounts/accountRequests";
import { pairingCodeSchema } from "../runtimes/pairing";
import { joinedServerSettingsSchema } from "../runtimes/runtimeStatus";
import { absolutePathSchema } from "./folders";

export const serverOriginSchema = z
  .url({ protocol: /^https?$/ })
  .refine(
    (url) => URL.canParse(url) && new URL(url).origin === url,
    "a server is an origin such as https://notes.example.com",
  );

const joinedAddressSchema = z.url({ protocol: /^https?$/ }).refine((url) => {
  if (!URL.canParse(url)) return false;
  const { origin } = new URL(url);
  const [, workspaceId] = url.split(`${origin}/w/`);
  return (
    url === origin ||
    url === `${origin}/pair` ||
    workspaceIdSchema.safeParse(workspaceId).success
  );
}, "a joined workspace is a server's origin, or that and /w/ and its id, or /pair while it waits");

export const homeWorkspaceSchema = z.strictObject({
  id: workspaceIdSchema,
  name: z.string().min(1).max(200),
  folder: absolutePathSchema,
  missing: z.boolean(),
});

export const joinedServerSchema = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("approving"),
    address: joinedAddressSchema,
    server: serverOriginSchema,
    link: z.url({ protocol: /^https?$/ }),
    code: pairingCodeSchema,
    expiresAt: timestampSchema,
  }),
  z.strictObject({
    state: z.literal("joined"),
    local: z.literal(true).optional(),
    here: z.literal(true).optional(),
    outdated: z.literal(true).optional(),
    remoteOff: z.enum(["server", "computer"]).optional(),
    undecided: z.literal(true).optional(),
    address: joinedAddressSchema,
    server: serverOriginSchema,
    runtimeId: runtimeIdSchema,
    workspaceId: workspaceIdSchema,
    workspaceName: z.string().min(1).max(200),
    owner: personNameSchema,
    online: z.boolean(),
    settings: joinedServerSettingsSchema,
  }),
  z.strictObject({
    state: z.literal("failed"),
    address: joinedAddressSchema,
    server: serverOriginSchema,
    message: z.string().min(1).max(2000),
  }),
]);

const movedFrom = {
  workspaceId: workspaceIdSchema,
  name: z.string().min(1).max(200),
  folder: absolutePathSchema,
  server: serverOriginSchema,
};

export const workspaceMoveSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("starting"), ...movedFrom }),
  z.strictObject({
    state: z.literal("approving"),
    ...movedFrom,
    link: z.url({ protocol: /^https?$/ }),
    code: pairingCodeSchema,
  }),
  z.strictObject({
    state: z.literal("copying"),
    ...movedFrom,
    copied: z.int().nonnegative(),
    files: z.int().nonnegative(),
  }),
  z.strictObject({ state: z.literal("finishing"), ...movedFrom }),
  z.strictObject({
    state: z.literal("moved"),
    ...movedFrom,
    synced: z.boolean(),
  }),
  z.strictObject({
    state: z.literal("failed"),
    ...movedFrom,
    message: z.string().min(1).max(2000),
  }),
]);

export const homeViewSchema = z.strictObject({
  homeFolder: absolutePathSchema,
  here: absolutePathSchema,
  defaultLocation: absolutePathSchema,
  suggestedName: workspaceNameSchema,
  workspaces: z.array(homeWorkspaceSchema),
  servers: z.array(joinedServerSchema),
  moves: z.array(workspaceMoveSchema),
  localOnly: z.literal(true).optional(),
});

export const newWorkspaceRequestSchema = z.strictObject({
  name: workspaceNameSchema,
  location: absolutePathSchema,
});

export const openFolderRequestSchema = z.strictObject({
  folder: absolutePathSchema,
});

export const serverRequestSchema = z.strictObject({
  server: z.url({ protocol: /^https?$/ }).max(2000),
});

export const joinRequestSchema = serverRequestSchema.extend({
  mode: z.enum(["local", "remote"]),
});

export const moveRequestSchema = z.strictObject({
  workspaceId: workspaceIdSchema,
  server: serverOriginSchema,
});

export const serverSettingsRequestSchema = z.strictObject({
  server: joinedAddressSchema,
  settings: joinedServerSettingsSchema
    .partial()
    .refine(
      (settings) => Object.keys(settings).length > 0,
      "names a setting to change",
    ),
});

export const serverModeRequestSchema = z.discriminatedUnion("mode", [
  z.strictObject({ server: joinedAddressSchema, mode: z.literal("local") }),
  z.strictObject({
    server: joinedAddressSchema,
    mode: z.literal("remote"),
    typed: z.string().max(2000),
  }),
]);

const localKeySchema = z.string().regex(/^[\w-]{16,100}$/);

export const localKeyAnswerSchema = z.strictObject({ key: localKeySchema });

export const localKeyMessageSchema = z.strictObject({
  v: z.literal(1),
  type: z.literal("local.key"),
  key: localKeySchema,
});

export type HomeWorkspace = z.infer<typeof homeWorkspaceSchema>;
export type JoinedServer = z.infer<typeof joinedServerSchema>;
export type WorkspaceMove = z.infer<typeof workspaceMoveSchema>;
export type MoveRequest = z.infer<typeof moveRequestSchema>;
export type HomeView = z.infer<typeof homeViewSchema>;
export type NewWorkspaceRequest = z.infer<typeof newWorkspaceRequestSchema>;
export type OpenFolderRequest = z.infer<typeof openFolderRequestSchema>;
export type ServerRequest = z.infer<typeof serverRequestSchema>;
export type ServerSettingsRequest = z.infer<typeof serverSettingsRequestSchema>;
export type JoinRequest = z.infer<typeof joinRequestSchema>;
export type ServerModeRequest = z.infer<typeof serverModeRequestSchema>;
export type JoinedServerSettingsChange = ServerSettingsRequest["settings"];
