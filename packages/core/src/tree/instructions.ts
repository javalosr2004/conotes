export const instructionsName = "CONOTES";
export const instructionsFile = `${instructionsName}.md`;
export const instructionsTitle = "Agent instructions";

export function isInstructionsPath(path: string): boolean {
  return path.slice(path.lastIndexOf("/") + 1) === instructionsFile;
}
