const titleLength = 80;

export function chatTitleFrom(text: string): string | null {
  const title = (text.split("\n")[0] ?? "").trim().slice(0, titleLength);
  return title === "" ? null : title;
}
