export class Explained extends Error {}

const localKeys = ["syscall", "errno", "path", "cmd"];

function keepsLocalDetails(error: unknown): boolean {
  let current = error;
  for (let depth = 0; current instanceof Error && depth < 8; depth += 1) {
    if (current instanceof Explained) return false;
    const found = current;
    if (
      found instanceof SyntaxError ||
      found.name === "ZodError" ||
      localKeys.some((key) => key in found)
    ) {
      return true;
    }
    current = found.cause;
  }
  return false;
}

export function errorText(error: unknown): string {
  if (keepsLocalDetails(error)) {
    console.error("Kept on this computer:", error);
    return "This computer could not read or write one of its files";
  }
  if (error instanceof Error && error.message !== "") return error.message;
  return "The agent stopped unexpectedly";
}
