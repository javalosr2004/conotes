export function launchCommand(
  env: NodeJS.ProcessEnv = process.env,
  script: string = process.argv[1] ?? "",
): string {
  const fromNpx = env.npm_command === "exec" || /[\\/]_npx[\\/]/.test(script);
  return fromNpx ? "npx conotes" : "conotes";
}
