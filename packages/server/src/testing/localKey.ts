import { localKeyAnswerSchema } from "@conotes/protocol";

export async function claimLocalKey(url: string): Promise<string> {
  const response = await fetch(`${url}/api/local/key`, {
    method: "POST",
    headers: { Origin: url },
  });
  return localKeyAnswerSchema.parse(await response.json()).key;
}
