const commandFileNames = ["opencode.json", "opencode.jsonc", "head"];

export function canRunCommands(path: string): boolean {
  const name = path.split(/[\\/]/).at(-1) ?? "";
  return commandFileNames.includes(
    name
      .normalize("NFKC")
      .toLowerCase()
      .replace(/:.*$|[. ]+$/, ""),
  );
}
