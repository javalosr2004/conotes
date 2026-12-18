import type { Replace } from "../renderers/replaceText";
import type { Found } from "./findMatches";
import { matchInWorker } from "./matchRunner";
import type { MatchRunner } from "./matchRunner";

export interface InlineMatcher {
  name: string;
  pattern: RegExp;
  draw(
    match: readonly string[],
    replace: Replace | null,
    doc: Document,
  ): HTMLElement;
}

export interface Matcher {
  readonly id: number;
  known(text: string): readonly Found[] | undefined;
  learn(texts: readonly string[]): Promise<void>;
  draw(...args: Parameters<InlineMatcher["draw"]>): HTMLElement | null;
}

export interface InlineMatchers {
  add(matcher: InlineMatcher, failed: (error: unknown) => void): () => void;
  list(): readonly Matcher[];
  subscribe(listener: () => void): () => void;
}

const batchChars = 50_000;
const rememberedTexts = 20_000;
const drawingMs = 500;

function batchesOf(texts: readonly string[]): string[][] {
  const batches: string[][] = [];
  let room = 0;
  for (const text of texts) {
    if (room < text.length) {
      batches.push([]);
      room = batchChars;
    }
    batches.at(-1)?.push(text);
    room -= text.length;
  }
  return batches;
}

export function createInlineMatchers(
  run: MatchRunner = matchInWorker,
): InlineMatchers {
  let matchers: readonly Matcher[] = [];
  let ids = 0;
  const listeners = new Set<() => void>();
  const update = (next: readonly Matcher[]): void => {
    matchers = next;
    for (const listener of listeners) listener();
  };

  function add(
    inline: InlineMatcher,
    failed: (error: unknown) => void,
  ): () => void {
    const { name, pattern } = inline;
    if (name.trim() === "" || !(pattern instanceof RegExp)) {
      throw new Error("An inline match needs a name and a pattern");
    }
    const { source } = pattern;
    const flags = `${pattern.flags.replace(/[gy]/g, "")}g`;
    const remembered = new Map<string, readonly Found[]>();
    let active = true;
    let spent = 0;
    const remove = (): void => {
      if (!active) return;
      active = false;
      update(matchers.filter((item) => item !== matcher));
    };
    const fail = (error: unknown): void => {
      if (!active) return;
      active = false;
      setTimeout(() => {
        failed(error);
        update(matchers.filter((item) => item !== matcher));
      }, 0);
    };
    const matcher: Matcher = {
      id: (ids += 1),
      known: (text) => (active ? remembered.get(text) : []),
      async learn(texts) {
        const asked = [...new Set(texts)];
        if (remembered.size + asked.length > rememberedTexts) {
          remembered.clear();
        }
        const missing = asked.filter((text) => !remembered.has(text));
        try {
          for (const batch of batchesOf(missing)) {
            if (!active) return;
            const found = await run({ source, flags, texts: batch });
            batch.forEach((text, at) => {
              remembered.set(text, found[at] ?? []);
            });
          }
        } catch (error) {
          fail(error);
        }
      },
      draw(...args) {
        if (!active) return null;
        if (spent === 0) {
          setTimeout(() => {
            spent = 0;
          }, 0);
        }
        const start = performance.now();
        try {
          return inline.draw(...args);
        } catch (error) {
          fail(error);
          return null;
        } finally {
          spent += performance.now() - start;
          if (spent > drawingMs) fail(new Error("Drawing took too long"));
        }
      },
    };
    update([...matchers, matcher]);
    return remove;
  }

  return {
    add,
    list: () => matchers,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
