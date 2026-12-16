import { createHash } from "node:crypto";
import { pageIdSchema } from "@conotes/protocol";
import { frontmatterField } from "./frontmatter";

export function derivedPageId(workspaceId: string, path: string): string {
  const hex = createHash("sha256")
    .update(`${workspaceId}\0${path}`)
    .digest("hex");
  const variant = ((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

export function frontmatterPageId(frontmatter: string): string | null {
  const id = frontmatterField(frontmatter, "id");
  return pageIdSchema.safeParse(id).success ? id : null;
}
