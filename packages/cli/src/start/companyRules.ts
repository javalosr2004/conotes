import { readFileSync } from "node:fs";
import { join } from "node:path";
import { companyRulesFileSchema } from "@conotes/protocol";

export function companyRulesPath(): string {
  if (process.platform === "darwin") {
    return "/Library/Application Support/CoNotes/policy.json";
  }
  if (process.platform === "win32") {
    const shared = process.env.ProgramData ?? "C:\\ProgramData";
    return join(shared, "CoNotes", "policy.json");
  }
  return "/etc/conotes/policy.json";
}

export function localAgentsOnly(path = companyRulesPath()): boolean {
  try {
    const rules: unknown = JSON.parse(readFileSync(path, "utf8"));
    return companyRulesFileSchema.parse(rules).localAgentsOnly;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return false;
    }
    console.error(
      `Could not read ${path}, so agents work only on this computer`,
      error,
    );
    return true;
  }
}
