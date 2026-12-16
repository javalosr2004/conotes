export interface Viewport {
  top: number;
  height: number;
  scrollTop: number;
}

export interface CaretBox {
  top: number;
  bottom: number;
}

export const comfortTop = 0.2;
export const comfortBottom = 0.7;
export const restingPoint = 0.4;

export function followScrollTop(
  caret: CaretBox,
  viewport: Viewport,
): number | null {
  const top = viewport.top + viewport.height * comfortTop;
  const bottom = viewport.top + viewport.height * comfortBottom;
  if (caret.top >= top && caret.bottom <= bottom) return null;
  const resting = viewport.top + viewport.height * restingPoint;
  return Math.max(0, Math.round(viewport.scrollTop + caret.top - resting));
}

export const stopEvents = [
  "wheel",
  "touchstart",
  "pointerdown",
  "keydown",
] as const;

export interface Follower {
  readonly followed: string | null;
  follow(clientId: string | null): void;
  reveal(caret: CaretBox): void;
  destroy(): void;
}

export interface FollowerOptions {
  events: EventTarget;
  viewport(): Viewport;
  scrollTo(top: number): void;
  onChange(clientId: string | null): void;
}

export function createFollower(options: FollowerOptions): Follower {
  let followed: string | null = null;
  const stop = (): void => {
    follower.follow(null);
  };
  const follower: Follower = {
    get followed() {
      return followed;
    },
    follow(clientId) {
      if (clientId === followed) return;
      const listening = followed !== null;
      followed = clientId;
      if (clientId !== null && !listening) {
        for (const type of stopEvents) {
          options.events.addEventListener(type, stop, {
            capture: true,
            passive: true,
          });
        }
      }
      if (clientId === null && listening) {
        for (const type of stopEvents) {
          options.events.removeEventListener(type, stop, { capture: true });
        }
      }
      options.onChange(clientId);
    },
    reveal(caret) {
      if (followed === null) return;
      const top = followScrollTop(caret, options.viewport());
      if (top !== null) options.scrollTo(top);
    },
    destroy() {
      if (followed !== null) follower.follow(null);
    },
  };
  return follower;
}

function scrolls(element: Element): boolean {
  const overflow =
    element.ownerDocument.defaultView?.getComputedStyle(element).overflowY;
  return (
    (overflow === "auto" || overflow === "scroll") &&
    element.scrollHeight > element.clientHeight
  );
}

export function scrollerOf(element: Element): Element | null {
  for (
    let node = element.parentElement;
    node !== null;
    node = node.parentElement
  ) {
    if (scrolls(node)) return node;
  }
  return null;
}

export function pageFollower(
  editorDom: HTMLElement,
  onChange: (clientId: string | null) => void,
): Follower {
  const win = editorDom.ownerDocument.defaultView;
  if (win === null) throw new Error("The editor needs a window");
  const reduced = (): boolean =>
    win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return createFollower({
    events: win,
    viewport() {
      const scroller = scrollerOf(editorDom);
      if (scroller === null) {
        return { top: 0, height: win.innerHeight, scrollTop: win.scrollY };
      }
      const box = scroller.getBoundingClientRect();
      return {
        top: box.top,
        height: box.height,
        scrollTop: scroller.scrollTop,
      };
    },
    scrollTo(top) {
      const behavior = reduced() ? "auto" : "smooth";
      (scrollerOf(editorDom) ?? win).scrollTo({ top, behavior });
    },
    onChange,
  });
}
