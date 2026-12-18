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
  sharedByChats?: boolean;
  askingMode?: string;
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
    sharedByChats: true,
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
    sharedByChats: true,
    launch: throughAdapter((found) => ({ CODEX_PATH: found })),
  },
  {
    id: "copilot",
    name: "Copilot",
    finds: "copilot",
    sharedByChats: true,
    launch: speaks("--acp"),
  },
  {
    id: "gemini",
    name: "Gemini",
    finds: "gemini",
    sharedByChats: true,
    launch: speaks("--acp"),
  },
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
  {
    id: "goose",
    name: "Goose",
    finds: "goose",
    launch: speaks("acp"),
  },
  {
    id: "qwen-code",
    name: "Qwen Code",
    finds: "qwen",
    launch: speaks("--acp"),
  },
  {
    id: "omp",
    name: "omp",
    finds: "omp",
    sharedByChats: true,
    launch: speaks("acp"),
  },
  {
    id: "pi",
    name: "Pi",
    finds: "pi",
    adapter: { package: "pi-acp", bin: "pi-acp" },
    launch: throughAdapter((found) => ({ PI_ACP_PI_COMMAND: found })),
  },
  {
    id: "amp",
    name: "Amp",
    finds: "amp-acp",
    launch: speaks(),
  },
  {
    id: "antigravity",
    name: "Antigravity",
    finds: "agy",
    launch: speaks("acp"),
  },
  {
    id: "auggie",
    name: "Auggie",
    finds: "auggie",
    launch: speaks("--acp"),
  },
  {
    id: "cline",
    name: "Cline",
    finds: "cline",
    launch: speaks("--acp"),
  },
  {
    id: "codebuddy-code",
    name: "CodeBuddy Code",
    finds: "codebuddy",
    launch: speaks("--acp"),
  },
  {
    id: "crow-cli",
    name: "Crow",
    finds: "crow-cli",
    launch: speaks("acp"),
  },
  {
    id: "deepagents",
    name: "Deep Agents",
    finds: "deepagents-acp",
    launch: speaks(),
  },
  {
    id: "devin",
    name: "Devin",
    finds: "devin",
    launch: speaks("acp"),
  },
  {
    id: "dimcode",
    name: "DimCode",
    finds: "dimcode",
    launch: speaks("acp"),
  },
  {
    id: "droid",
    name: "Factory Droid",
    finds: "droid",
    launch: speaks("exec", "--output-format", "acp-daemon"),
  },
  {
    id: "fast-agent",
    name: "fast-agent",
    finds: "fast-agent-acp",
    launch: speaks("-x"),
  },
  {
    id: "glm",
    name: "GLM Agent",
    finds: "glm-acp-agent",
    launch: speaks(),
  },
  {
    id: "grok",
    name: "Grok Build",
    finds: "grok",
    launch: speaks("agent", "stdio"),
  },
  {
    id: "hermes",
    name: "Hermes",
    finds: "hermes-acp",
    launch: speaks(),
  },
  {
    id: "junie",
    name: "Junie",
    finds: "junie",
    launch: speaks("--acp=true"),
  },
  {
    id: "kilo",
    name: "Kilo Code",
    finds: "kilo",
    launch: speaks("acp"),
  },
  {
    id: "kimchi",
    name: "Kimchi",
    finds: "kimchi",
    launch: speaks("--mode", "acp"),
  },
  {
    id: "kimi",
    name: "Kimi",
    finds: "kimi",
    launch: speaks("acp"),
  },
  {
    id: "kiro",
    name: "Kiro",
    finds: "kiro-cli",
    launch: speaks("acp"),
  },
  {
    id: "minion-code",
    name: "Minion Code",
    finds: "minion-code",
    launch: speaks("acp"),
  },
  {
    id: "mistral-vibe",
    name: "Mistral Vibe",
    finds: "vibe-acp",
    launch: speaks(),
  },
  {
    id: "qoder",
    name: "Qoder",
    finds: "qodercli",
    launch: speaks("--acp"),
  },
  {
    id: "stakpak",
    name: "Stakpak",
    finds: "stakpak",
    launch: speaks("acp"),
  },
  {
    id: "vtcode",
    name: "VT Code",
    finds: "vtcode",
    launch: speaks("acp"),
  },
];
