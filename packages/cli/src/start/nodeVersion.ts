export const neededNode = { major: 22, minor: 13 };

export function nodeVersionProblem(version: string): string | null {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  const recent =
    major > neededNode.major ||
    (major === neededNode.major && minor >= neededNode.minor);
  return recent
    ? null
    : `CoNotes needs Node.js ${String(neededNode.major)}.${String(neededNode.minor)} or newer; this is ${version}`;
}
