import { z } from "zod";
import { chatIdSchema, pageIdSchema } from "../ids";
import { absolutePathSchema } from "../home/folders";

export const placeSchema = z.strictObject({
  kind: z.enum(["folder", "file"]),
  path: absolutePathSchema,
});

export const placeListSchema = z
  .array(placeSchema)
  .max(32)
  .refine(
    (places) =>
      new Set(places.map((place) => place.path)).size === places.length,
    "each place is listed once",
  );

export const defaultLevelSchema = z.enum(["page", "folder", "workspace"]);

export const placesChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("chat"), places: placeListSchema }),
  z.strictObject({
    kind: z.literal("default"),
    level: defaultLevelSchema,
    places: placeListSchema.nullable(),
  }),
]);

export const placesRequestSchema = z
  .strictObject({
    chatId: chatIdSchema.nullable(),
    pages: z.array(pageIdSchema).max(256),
    change: placesChangeSchema.nullable(),
  })
  .refine(
    ({ chatId, change }) => change?.kind !== "chat" || chatId !== null,
    "only a chat has places of its own",
  )
  .refine(
    ({ pages, change }) =>
      change?.kind !== "default" ||
      change.level === "workspace" ||
      pages.length > 0,
    "a page or folder default needs the page",
  );

export const placeViewSchema = z.strictObject({
  kind: placeSchema.shape.kind,
  path: absolutePathSchema,
  branch: z.string().min(1).max(255).nullable(),
  missing: z.boolean(),
});

export const placesViewSchema = z.strictObject({
  places: z.array(placeViewSchema).max(32),
  from: z.enum(["chat", "page", "folder", "workspace", "none"]),
  fromPage: pageIdSchema.nullable(),
  defaults: z.strictObject({
    page: placeListSchema.nullable(),
    folder: placeListSchema.nullable(),
    workspace: placeListSchema.nullable(),
  }),
  recent: z.array(placeViewSchema).max(10),
  home: absolutePathSchema,
});

export const placesAnswerSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("shown"),
    view: placesViewSchema,
    madeDefault: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("failed"),
    message: z.string().min(1).max(2000),
  }),
]);

export type Place = z.infer<typeof placeSchema>;
export type DefaultLevel = z.infer<typeof defaultLevelSchema>;
export type PlacesChange = z.infer<typeof placesChangeSchema>;
export type PlacesRequest = z.infer<typeof placesRequestSchema>;
export type PlaceView = z.infer<typeof placeViewSchema>;
export type PlacesView = z.infer<typeof placesViewSchema>;
export type PlacesAnswer = z.infer<typeof placesAnswerSchema>;
