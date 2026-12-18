import {
  cpSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, sep } from "node:path";
import { build } from "esbuild";

const here = import.meta.dirname;
const dist = join(here, "dist");
const webDist = join(here, "..", "web", "dist");
const webPackagesFile = join(webDist, ".bundled-packages.json");
const licenseFile =
  /^(licen[cs]e|copying|notice)(-[\w-]+)?(\.(md|txt|markdown))?$/i;

function packageFolderOf(path) {
  const parts = path.split(sep);
  const last = parts.lastIndexOf("node_modules");
  if (last === -1) return null;
  const scoped = parts[last + 1]?.startsWith("@");
  const length = last + (scoped ? 3 : 2);
  return parts.length > length ? parts.slice(0, length).join(sep) : null;
}

function noticeOf(folder) {
  const manifest = JSON.parse(
    readFileSync(join(folder, "package.json"), "utf8"),
  );
  if (manifest.name === "conotes" || manifest.name.startsWith("@conotes/")) {
    return null;
  }
  const texts = readdirSync(folder)
    .filter((name) => licenseFile.test(name))
    .toSorted()
    .map((name) => readFileSync(join(folder, name), "utf8").trim());
  const source =
    typeof manifest.repository === "string"
      ? manifest.repository
      : (manifest.repository?.url ?? manifest.homepage ?? "");
  const heading = [
    `${manifest.name} ${manifest.version}`,
    `License: ${manifest.license ?? "see below"}`,
    ...(source === "" ? [] : [`Source: ${source}`]),
  ];
  const body =
    texts.length === 0 ? ["The package ships no license text."] : texts;
  return {
    key: `${manifest.name}@${manifest.version}`,
    text: `${heading.join("\n")}\n\n${body.join("\n\n")}`,
  };
}

function thirdPartyNotices(folders) {
  const notices = new Map();
  for (const folder of folders) {
    const notice = noticeOf(folder);
    if (notice !== null) notices.set(notice.key, notice.text);
  }
  const sorted = [...notices.keys()].toSorted();
  return [
    "CoNotes bundles the following third-party software into dist/app.mjs and",
    "dist/web. Each package's license and notices follow.",
    "",
    ...sorted.map((key) => `${"=".repeat(72)}\n${notices.get(key)}\n`),
  ].join("\n");
}

const app = await build({
  entryPoints: [join(here, "src", "bin.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: join(dist, "app.mjs"),
  logLevel: "warning",
  external: ["bufferutil", "utf-8-validate"],
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  metafile: true,
});
await build({
  entryPoints: [join(here, "src", "start", "conotes.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node14",
  outfile: join(dist, "conotes.mjs"),
  logLevel: "warning",
});

if (!existsSync(webPackagesFile)) {
  throw new Error("The web app is not built. Run: pnpm build");
}
rmSync(join(dist, "web"), { recursive: true, force: true });
cpSync(webDist, join(dist, "web"), {
  recursive: true,
  filter: (path) => path !== webPackagesFile,
});
const bundled = new Set(
  [
    ...Object.keys(app.metafile.inputs).map((input) => resolve(input)),
    ...JSON.parse(readFileSync(webPackagesFile, "utf8")),
  ]
    .map(packageFolderOf)
    .filter((folder) => folder !== null),
);
writeFileSync(join(dist, "THIRD_PARTY_LICENSES"), thirdPartyNotices(bundled));
const appTypes = readFileSync(
  join(here, "..", "web", "src", "app", "api.ts"),
  "utf8",
).trimEnd();
const manifestTypes = `export interface Manifest {
  id: string;
  name: string;
  version: string;
  apiVersion: 1;
  author?: string;
  description?: string;
  main?: string;
  styles?: string;
}

export type PluginActivate = (
  app: App,
) => undefined | Dispose | Promise<undefined | Dispose>;`;
writeFileSync(join(dist, "plugin.d.ts"), `${appTypes}\n\n${manifestTypes}\n`);
cpSync(join(here, "..", "..", "README.md"), join(here, "README.md"));
