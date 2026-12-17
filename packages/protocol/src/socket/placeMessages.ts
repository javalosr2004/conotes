import { z } from "zod";
import { runtimeIdSchema } from "../ids";
import { placesShowRequestSchema, placesShownSchema } from "../places/places";
import { versionField } from "./envelope";

const placesAddress = { ...versionField, requestId: z.uuid() };

const placesShown = z.strictObject({
  ...placesAddress,
  type: z.literal("places.shown"),
  answer: placesShownSchema,
});

export const placeClientMessageSchemas = [
  z.strictObject({
    ...placesAddress,
    type: z.literal("places.show"),
    runtimeId: runtimeIdSchema,
    request: placesShowRequestSchema,
  }),
] as const;

export const placeServerMessageSchemas = [placesShown] as const;

export const placeServerToRuntimeSchemas = [
  z.strictObject({
    ...placesAddress,
    type: z.literal("places.show"),
    request: placesShowRequestSchema,
  }),
] as const;

export const placeRuntimeToServerSchemas = [placesShown] as const;
