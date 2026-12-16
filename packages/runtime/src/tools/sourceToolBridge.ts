import { fileURLToPath } from "node:url";
import type { ToolBridge } from "./toolBridge";

export function sourceToolBridge(): ToolBridge {
  return {
    command: process.execPath,
    args: [
      "--import",
      import.meta.resolve("tsx"),
      fileURLToPath(new URL("./toolBridgeProcess.ts", import.meta.url)),
    ],
  };
}
