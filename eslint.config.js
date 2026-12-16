import { readFileSync, readdirSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import { defineConfig } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

const root = dirname(fileURLToPath(import.meta.url));

const allowedWorkspaceImports = {
  protocol: [],
  core: ["protocol"],
  editor: ["core"],
  web: ["editor"],
  server: ["core"],
  runtime: ["core"],
  cli: ["server", "runtime"],
  e2e: ["cli"],
  bench: ["core"],
};

function reachable(folder) {
  const found = new Set();
  const visit = (name) => {
    for (const next of allowedWorkspaceImports[name] ?? []) {
      if (!found.has(next)) {
        found.add(next);
        visit(next);
      }
    }
  };
  visit(folder);
  return found;
}

function readManifest(folder) {
  const manifest = JSON.parse(
    readFileSync(join(root, folder, "package.json"), "utf8"),
  );
  return {
    folder,
    path: join(root, folder),
    name: manifest.name,
    dependencies: new Set(
      [
        manifest.dependencies,
        manifest.devDependencies,
        manifest.peerDependencies,
      ].flatMap((list) => Object.keys(list ?? {})),
    ),
  };
}

const workspacePackages = [
  ...readdirSync(join(root, "packages")).map((name) => `packages/${name}`),
  "e2e",
  "bench",
].map(readManifest);
const rootPackage = readManifest(".");
const packageByName = new Map(
  workspacePackages.map((entry) => [entry.name, entry]),
);

function owningPackage(filename) {
  return (
    workspacePackages.find((entry) => filename.startsWith(entry.path + sep)) ??
    rootPackage
  );
}

function bareName(source) {
  const parts = source.split("/");
  return source.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

function importProblem(filename, source) {
  const owner = owningPackage(filename);
  if (source.startsWith(".")) {
    const target = resolve(dirname(filename), source);
    const inside =
      owner === rootPackage ||
      target === owner.path ||
      target.startsWith(owner.path + sep);
    return inside ? null : `${source} reaches outside ${owner.name}`;
  }
  if (source.startsWith("node:") || builtinModules.includes(source)) {
    return null;
  }
  const name = bareName(source);
  const target = packageByName.get(name);
  if (target) {
    if (source !== name) return `import ${name} through its index only`;
    const lastFolder = target.folder.split("/").pop();
    const ownFolder = owner.folder.split("/").pop();
    if (!reachable(ownFolder).has(lastFolder)) {
      return `${owner.name} may not depend on ${name}`;
    }
  }
  if (!owner.dependencies.has(name)) {
    return `${name} is not listed in ${owner.name}'s package.json`;
  }
  return null;
}

const boundaries = {
  rules: {
    "package-boundaries": {
      meta: { type: "problem", schema: [] },
      create(context) {
        const checkLiteral = (literal) => {
          if (literal?.type !== "Literal") return;
          if (typeof literal.value !== "string") return;
          const problem = importProblem(context.filename, literal.value);
          if (problem !== null)
            context.report({ node: literal, message: problem });
        };
        const check = (node) => {
          checkLiteral(node.source);
        };
        return {
          ImportDeclaration: check,
          ExportNamedDeclaration: check,
          ExportAllDeclaration: check,
          ImportExpression: check,
          TSImportType: (node) => {
            checkLiteral(node.argument?.literal ?? node.source);
          },
          TSImportEqualsDeclaration: (node) => {
            checkLiteral(node.moduleReference?.expression);
          },
        };
      },
    },
  },
};

const mutableStateBans = [
  {
    selector: "Program > VariableDeclaration[kind!='const']",
    message: "Module-level mutable state: pass configuration explicitly.",
  },
  {
    selector:
      "Program > ExportNamedDeclaration > VariableDeclaration[kind!='const']",
    message: "Module-level mutable state: pass configuration explicitly.",
  },
];

const sideEffectBans = [
  {
    selector: "Program > ExpressionStatement[directive=undefined]",
    message: "Side effect on import: start things explicitly.",
  },
];

const loops = [
  "ForStatement",
  "ForOfStatement",
  "ForInStatement",
  "WhileStatement",
  "DoWhileStatement",
  "CallExpression[callee.property.name=/^(forEach|map|filter|some|every|find|findIndex|flatMap|reduce)$/] > :function",
];

const hotPathBans = loops
  .flatMap((loop) => [
    {
      selector: `${loop} SpreadElement`,
      message: "Hot path: no spreading inside loops.",
    },
    {
      selector: `${loop} CallExpression[callee.property.name=/^(forEach|reduce)$/]`,
      message: "Hot path: no forEach or reduce inside loops.",
    },
    {
      selector: `${loop} MemberExpression[object.name='JSON']`,
      message: "Hot path: no JSON work inside loops.",
    },
  ])
  .concat({
    selector: "UnaryExpression[operator='delete']",
    message: "Hot path: no delete.",
  });

const browserOnlyGlobals = [
  "window",
  "document",
  "navigator",
  "localStorage",
  "sessionStorage",
  "location",
  "HTMLElement",
];
const nodeOnlyGlobals = [
  "process",
  "Buffer",
  "require",
  "module",
  "__dirname",
  "__filename",
  "global",
  "setImmediate",
];
const networkGlobals = ["fetch", "WebSocket", "XMLHttpRequest", "EventSource"];

const nodeImportBans = {
  paths: builtinModules.map((name) => ({
    name,
    message: "This package never touches Node APIs.",
  })),
  patterns: [
    { group: ["node:*"], message: "This package never touches Node APIs." },
  ],
};

export default defineConfig(
  {
    ignores: [
      "**/node_modules/",
      "**/dist/",
      "**/.tsbuild/",
      ".verify/",
      "e2e/fixtures/",
      "bench/fixtures/",
    ],
  },
  js.configs.recommended,
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: [
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: root },
    },
    rules: {
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: false },
      ],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        { assertionStyle: "never" },
      ],
      "@typescript-eslint/no-floating-promises": [
        "error",
        {
          allowForKnownSafeCalls: [
            {
              from: "package",
              package: "node:test",
              name: ["test", "describe", "it", "suite"],
            },
          ],
        },
      ],
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true },
      ],
    },
  },
  {
    files: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.mjs"],
    plugins: { conotes: boundaries },
    linterOptions: {
      noInlineConfig: true,
      reportUnusedDisableDirectives: "error",
    },
    rules: {
      "conotes/package-boundaries": "error",
      "no-restricted-syntax": ["error", ...mutableStateBans, ...sideEffectBans],
      "id-denylist": ["error", "held", "known", "put", "fit", "wait", "report"],
    },
  },
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["**/*.tsx"],
    extends: [reactHooks.configs.flat.recommended],
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    files: ["packages/core/src/**", "packages/protocol/src/**"],
    ignores: ["**/*.test.ts", "**/testing/**"],
    rules: {
      "no-restricted-imports": ["error", nodeImportBans],
      "no-restricted-globals": [
        "error",
        ...[...browserOnlyGlobals, ...nodeOnlyGlobals, ...networkGlobals],
      ],
    },
  },
  {
    files: ["packages/editor/src/**", "packages/web/src/**"],
    ignores: ["**/*.test.ts", "**/testing/**"],
    rules: {
      "no-restricted-imports": ["error", nodeImportBans],
      "no-restricted-globals": ["error", ...nodeOnlyGlobals],
    },
  },
  {
    files: ["**/*.hot.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...mutableStateBans,
        ...sideEffectBans,
        ...hotPathBans,
      ],
    },
  },
  {
    files: [
      "**/*.test.ts",
      "**/*.test.mjs",
      "packages/web/src/main.tsx",
      "packages/cli/src/bin.ts",
      "e2e/look.ts",
      "e2e/runJourneys.ts",
      "e2e/journeys/**",
      "packages/runtime/src/agents/fake/fakeAgentProcess.ts",
    ],
    rules: {
      "no-restricted-syntax": ["error", ...mutableStateBans],
    },
  },
);
