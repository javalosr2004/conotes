import type { FileLinks } from "../nodes/nodeViews";

const controls =
  "a[href], button, input, select, textarea, label, summary, audio, video, iframe, [tabindex], [contenteditable='true']";
const textFields =
  "input:not([type='checkbox'], [type='radio'], [type='button'], [type='range'], [type='color']), select, textarea, [contenteditable='true']";

export function controlAt(event: Event, within: HTMLElement): Element | null {
  for (const target of event.composedPath()) {
    if (target === within) return null;
    if (target instanceof Element && target.matches(controls)) return target;
  }
  return null;
}

export function isForControl(event: Event, within: HTMLElement): boolean {
  const control = controlAt(event, within);
  if (control === null) return false;
  const shortcut =
    event instanceof KeyboardEvent && (event.metaKey || event.ctrlKey);
  return !shortcut || control.matches(textFields);
}

export function openLinksIn(
  element: HTMLElement,
  links: Pick<FileLinks, "openLink">,
): void {
  element.addEventListener("click", (event) => {
    const link = controlAt(event, element)?.closest("a[href]");
    const href = link?.getAttribute("href");
    if (href == null || event.defaultPrevented) return;
    event.preventDefault();
    links.openLink(href);
  });
}
