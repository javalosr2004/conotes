import { z } from "zod";
import { chatIdSchema, pageIdSchema, workspaceIdSchema } from "../ids";
import { serverOriginSchema } from "../home/homeRequests";
import { placeListSchema, placeSchema } from "../places/places";

export const workspacePlacesSchema = z.strictObject({
  workspace: placeListSchema.optional(),
  folders: z.record(pageIdSchema, placeListSchema),
  pages: z.record(pageIdSchema, placeListSchema),
  chats: z.record(chatIdSchema, placeListSchema),
});

export const placesServerKeySchema = z.union([
  z.literal("local"),
  serverOriginSchema,
]);

export const placesFileSchema = z.strictObject({
  servers: z.record(
    placesServerKeySchema,
    z.record(workspaceIdSchema, workspacePlacesSchema),
  ),
  recent: z.array(placeSchema).max(10),
});

export type WorkspacePlaces = z.infer<typeof workspacePlacesSchema>;
export type PlacesFile = z.infer<typeof placesFileSchema>;
