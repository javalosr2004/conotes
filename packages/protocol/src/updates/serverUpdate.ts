import { z } from "zod";

export const releaseVersionSchema = z
  .string()
  .max(50)
  .regex(/^\d+\.\d+\.\d+$/);

export const serverUpdateSchema = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.enum(["unknown", "current"]),
    running: releaseVersionSchema,
  }),
  z.strictObject({
    state: z.enum(["available", "needs-image", "failed"]),
    running: releaseVersionSchema,
    latest: releaseVersionSchema,
  }),
]);

export const ownerUpdateSchema = serverUpdateSchema.nullable();

export const updateRequestSchema = z.strictObject({
  version: releaseVersionSchema,
});

export const npmReleaseSchema = z.object({
  version: releaseVersionSchema,
  engines: z.object({ node: z.string().max(100).optional() }).optional(),
  dist: z.object({
    tarball: z.url({ protocol: /^https?$/ }),
    integrity: z.string().regex(/^sha512-[A-Za-z0-9+/]+={0,2}$/),
  }),
});

export const releaseManifestSchema = z.object({
  version: releaseVersionSchema,
});

export function isNewerRelease(version: string, than: string): boolean {
  const a = version.split(".").map(Number);
  const b = than.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

export type ServerUpdate = z.infer<typeof serverUpdateSchema>;
export type UpdateRequest = z.infer<typeof updateRequestSchema>;
export type NpmRelease = z.infer<typeof npmReleaseSchema>;
