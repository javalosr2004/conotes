export interface TitleField {
  dom: HTMLElement;
  set(title: string): void;
  focusEnd(): void;
  selectAll(): void;
}

export interface TitleOptions {
  onCommit(title: string): void;
  onLeave(): void;
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function createTitleField(
  doc: Document,
  initial: string,
  options: TitleOptions,
  editable = true,
): TitleField {
  const field = doc.createElement("h1");
  field.className = "conotes-title";
  field.contentEditable = editable ? "plaintext-only" : "false";
  field.spellcheck = true;
  field.dataset.placeholder = "Untitled";
  let committed = clean(initial);
  const showEmpty = (): void => {
    field.classList.toggle("is-empty", clean(field.textContent) === "");
  };
  const commit = (): void => {
    const title = clean(field.textContent);
    if (title === committed) return;
    committed = title;
    options.onCommit(title);
  };
  const caretAtEnd = (): boolean => {
    const selection = doc.getSelection();
    if (!selection?.isCollapsed) return false;
    const range = doc.createRange();
    range.selectNodeContents(field);
    range.setStart(selection.focusNode ?? field, selection.focusOffset);
    return range.toString() === "";
  };
  field.textContent = committed;
  showEmpty();
  field.addEventListener("input", showEmpty);
  field.addEventListener("blur", commit);
  field.addEventListener("keydown", (event) => {
    const leaving =
      event.key === "Enter" || (event.key === "ArrowDown" && caretAtEnd());
    if (!leaving || event.isComposing) return;
    event.preventDefault();
    commit();
    options.onLeave();
  });
  return {
    dom: field,
    set(title) {
      committed = clean(title);
      if (doc.activeElement === field) return;
      field.textContent = committed;
      showEmpty();
    },
    focusEnd() {
      field.focus();
      const selection = doc.getSelection();
      selection?.selectAllChildren(field);
      selection?.collapseToEnd();
    },
    selectAll() {
      field.focus();
      doc.getSelection()?.selectAllChildren(field);
    },
  };
}
