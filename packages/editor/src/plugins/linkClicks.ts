import { Plugin } from "prosemirror-state";

export function linkClicksPlugin(open: (href: string) => void): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        click(view, event) {
          const { target } = event;
          if (event.defaultPrevented || !(target instanceof Element)) {
            return false;
          }
          const href = target.closest("a[href]")?.getAttribute("href");
          if (href == null || !view.dom.contains(target)) return false;
          event.preventDefault();
          const selection = view.dom.ownerDocument.getSelection();
          const selecting = selection?.isCollapsed === false;
          if (event.button === 0 && !event.shiftKey && !selecting) open(href);
          return true;
        },
      },
    },
  });
}
