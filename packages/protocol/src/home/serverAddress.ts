const schemePattern = /^[a-z][a-z0-9+.-]*:\/\//i;
const ipv4Pattern = /^\d{1,3}(\.\d{1,3}){3}$/;

function plainHttpHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.startsWith("[") ||
    ipv4Pattern.test(hostname)
  );
}

export function serverOriginOf(address: string): string | null {
  const typed = address.trim();
  if (typed === "") return null;
  let candidate = typed;
  if (!schemePattern.test(typed)) {
    if (!URL.canParse(`http://${typed}`)) return null;
    const hostname = new URL(`http://${typed}`).hostname;
    candidate = `${plainHttpHost(hostname) ? "http" : "https"}://${typed}`;
  }
  if (!URL.canParse(candidate)) return null;
  const url = new URL(candidate);
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.hostname === "") return null;
  return url.origin;
}
