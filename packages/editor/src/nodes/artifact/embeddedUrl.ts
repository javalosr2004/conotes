export function embeddedUrl(url: string): string {
  const [address = "", fragment] = url.split(/(?=#)/);
  const query = address.includes("?") ? "&embed" : "?embed";
  return `${address}${query}${fragment ?? ""}`;
}
