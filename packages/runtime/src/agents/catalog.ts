export interface AgentCommand {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export type SessionMeta = Record<string, Record<string, unknown>>;

export interface CatalogAgent {
  id: string;
  name: string;
  finds: string;
  adapter?: { package: string; bin: string };
  install?: { command: string; page: string };
  signInCommand?: string;
  reportsSignIn?: boolean;
  askingMode?: string;
  loadsAgentsFileUpTo?: number;
  sessionMetaForOthers?: SessionMeta;
  launch: (found: string, adapter: string | null) => AgentCommand;
}

function speaks(...args: string[]): CatalogAgent["launch"] {
  return (found) => ({ command: found, args, env: {} });
}

function throughAdapter(
  env: (found: string) => Record<string, string>,
): CatalogAgent["launch"] {
  return (found, adapter) => ({
    command: adapter ?? found,
    args: [],
    env: env(found),
  });
}

export const catalog: readonly CatalogAgent[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    finds: "claude",
    adapter: {
      package: "@agentclientprotocol/claude-agent-acp",
      bin: "claude-agent-acp",
    },
    install: {
      command:
        process.platform === "win32"
          ? "irm https://claude.ai/install.ps1 | iex"
          : "curl -fsSL https://claude.ai/install.sh | bash",
      page: "https://code.claude.com/docs/en/setup",
    },
    signInCommand: "claude auth login",
    reportsSignIn: true,
    askingMode: "default",
    sessionMetaForOthers: { claudeCode: { options: { settingSources: [] } } },
    launch: throughAdapter((found) => ({ CLAUDE_CODE_EXECUTABLE: found })),
  },
  {
    id: "codex",
    name: "Codex",
    finds: "codex",
    adapter: { package: "@agentclientprotocol/codex-acp", bin: "codex-acp" },
    install: {
      command: "npm install -g @openai/codex",
      page: "https://github.com/openai/codex",
    },
    signInCommand: "codex login",
    reportsSignIn: true,
    loadsAgentsFileUpTo: 32_768,
    launch: throughAdapter((found) => ({ CODEX_PATH: found })),
  },
  { id: "copilot", name: "Copilot", finds: "copilot", launch: speaks("--acp") },
  { id: "gemini", name: "Gemini", finds: "gemini", launch: speaks("--acp") },
  {
    id: "opencode",
    name: "OpenCode",
    finds: "opencode",
    launch: speaks("acp"),
  },
  {
    id: "cursor",
    name: "Cursor",
    finds: "cursor-agent",
    launch: speaks("acp"),
  },
  { id: "goose", name: "Goose", finds: "goose", launch: speaks("acp") },
  {
    id: "qwen-code",
    name: "Qwen Code",
    finds: "qwen",
    launch: speaks("--acp"),
  },
];
