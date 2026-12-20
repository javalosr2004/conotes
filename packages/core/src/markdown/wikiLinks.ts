import type { MarkdownIt, Token } from "markdown-it";

export function wikiHref(target: string): string {
  return `wikilink:${encodeURIComponent(target)}`;
}

export function wikiTarget(href: string): string | null {
  if (!href.startsWith("wikilink:")) return null;
  try {
    const target = decodeURIComponent(href.slice(9));
    return target !== "" && !/[\r\n[\]|]/.test(target) ? target : null;
  } catch {
    return null;
  }
}

export function wikiLinks(md: MarkdownIt): void {
  const previousLinks = new WeakMap<Token, number>();
  md.inline.ruler.before("link", "wikilink", (state, silent) => {
    const start = state.pos;
    const embed = state.src.startsWith("![[", start);
    if (!embed && !state.src.startsWith("[[", start)) return false;
    const bodyStart = start + (embed ? 3 : 2);
    const end = state.src.indexOf("]]", bodyStart);
    if (end < 0 || end + 2 > state.posMax) return false;
    const body = state.src.slice(bodyStart, end);
    if (/[\r\n[\]]/.test(body)) return false;
    const pipe = body.indexOf("|");
    const target = (pipe < 0 ? body : body.slice(0, pipe)).trim();
    if (target === "" || target.includes("\\") || /\p{Surrogate}/u.test(target))
      return false;
    const label = pipe < 0 ? target : body.slice(pipe + 1);
    if (label === "") return false;
    if (!silent) {
      if (embed) {
        const image = state.push("image", "img", 0);
        image.attrSet("src", wikiHref(target));
        const text = new state.Token("text", "", 0);
        text.content = label;
        image.children = [text];
      } else {
        if (state.linkLevel > 0) return false;
        const open = state.push("link_open", "a", 1);
        open.attrSet("href", wikiHref(target));
        const previous = state.tokens.at(-2);
        const index = previous ? (previousLinks.get(previous) ?? -1) + 1 : 0;
        if (index > 0) open.attrSet("data-wiki-index", String(index));
        if (pipe < 0) state.push("text", "", 0).content = label;
        else {
          const tokens: Token[] = [];
          md.inline.parse(label, md, state.env, tokens);
          if (
            tokens.some(
              (token) => token.type === "link_open" || token.type === "image",
            )
          ) {
            state.push("text", "", 0).content = label;
          } else state.tokens.push(...tokens);
        }
        previousLinks.set(state.push("link_close", "a", -1), index);
      }
    }
    state.pos = end + 2;
    return true;
  });
}
