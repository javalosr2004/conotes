import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { FileLinks } from "../nodes/nodeViews";
import { isForControl, openLinksIn } from "../renderers/controls";
import { replaceText } from "../renderers/replaceText";
import type { Replace } from "../renderers/replaceText";
import type { DrawInTurn } from "./drawInTurn";
import type { Matcher } from "./matchers";

const chipClass = "inline-match";
const refocus = new WeakMap<EditorView, number>();

export function isForChipControl(event: Event): boolean {
  const { target } = event;
  const chip = target instanceof Element && target.closest(`.${chipClass}`);
  return chip instanceof HTMLElement && isForControl(event, chip);
}

export function drawChip(
  view: EditorView,
  getPos: () => number | undefined,
  matcher: Matcher,
  match: readonly string[],
  links: Pick<FileLinks, "openLink">,
  drawInTurn: DrawInTurn,
): HTMLElement {
  const doc = view.dom.ownerDocument;
  const chip = doc.createElement("span");
  chip.className = chipClass;
  const [text = ""] = match;

  const replace: Replace = (next) => {
    if (view.isDestroyed || !view.editable || !chip.isConnected) return false;
    const pos = getPos();
    if (pos === undefined) return false;
    const $pos = view.state.doc.resolve(pos);
    const end = Math.min($pos.pos + text.length, $pos.end());
    if (view.state.doc.textBetween(pos, end) !== text) return false;
    if (chip.contains(doc.activeElement)) refocus.set(view, pos);
    replaceText(view, pos, text, next.replace(/\s*[\r\n]+\s*/g, " "));
    return true;
  };

  chip.append(text);
  drawInTurn(chip, () => {
    const drawn = matcher.draw(match, view.editable ? replace : null, doc);
    if (drawn !== null) chip.replaceChildren(drawn);
    const pos = getPos();
    if (pos === undefined || refocus.get(view) !== pos) return;
    refocus.delete(view);
    queueMicrotask(() => {
      chip.querySelector<HTMLElement>("a, button, input, [tabindex]")?.focus();
    });
  });
  openLinksIn(chip, links);
  chip.addEventListener("mousedown", (event) => {
    const pos = getPos();
    if (pos === undefined || !view.editable || isForControl(event, chip)) {
      return;
    }
    event.preventDefault();
    const { doc: page, tr } = view.state;
    view.dispatch(
      tr.setSelection(TextSelection.create(page, pos + text.length)),
    );
    view.focus();
  });
  return chip;
}
