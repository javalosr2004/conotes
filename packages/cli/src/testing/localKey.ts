import { localKeyAnswerSchema } from "@conotes/protocol";

export async function localKeyFrom(url: string): Promise<string> {
  const answer = await fetch(`${url}/api/local/key`, {
    method: "POST",
    headers: { Origin: url },
  });
  return localKeyAnswerSchema.parse(await answer.json()).key;
}
