import { z } from "zod";
import { runtimeIdSchema } from "../ids";
import { placesAnswerSchema, placesRequestSchema } from "../places/places";
import { versionField } from "./envelope";

const placesAddress = { ...versionField, requestId: z.uuid() };

const placesAnswered = z.strictObject({
  ...placesAddress,
  type: z.literal("places.answered"),
  answer: placesAnswerSchema,
});

export const placeClientMessageSchemas = [
  z.strictObject({
    ...placesAddress,
    type: z.literal("places.ask"),
    runtimeId: runtimeIdSchema,
    request: placesRequestSchema,
  }),
] as const;

export const placeServerMessageSchemas = [placesAnswered] as const;

export const placeServerToRuntimeSchemas = [
  z.strictObject({
    ...placesAddress,
    type: z.literal("places.ask"),
    request: placesRequestSchema,
  }),
] as const;

export const placeRuntimeToServerSchemas = [placesAnswered] as const;
