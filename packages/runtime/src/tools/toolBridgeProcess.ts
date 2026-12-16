import { bridgeTools, toolsUrlEnv } from "./toolBridge";

await bridgeTools(
  process.env[toolsUrlEnv] ?? "",
  process.stdin,
  process.stdout,
);
