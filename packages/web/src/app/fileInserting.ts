import { viewerKind } from "../files/viewerKind";
import type { BaseApp as App } from "./api";

const pictures =
  "image/png,image/jpeg,image/gif,image/webp,image/avif,image/svg+xml";

function markdownFor(name: string, path: string, href: string): string {
  const image = viewerKind(path) === "image";
  const label = (image ? name.replace(/\.[^.]+$/, "") : name)
    .replace(/\s+/g, " ")
    .replace(/[\\[\]*_`<>]/g, "\\$&");
  return `${image ? "!" : ""}[${label}](${href})`;
}

async function insertFiles(app: App, files: readonly File[]): Promise<void> {
  const page = app.pages.active();
  const [first] = files;
  if (page === null || first === undefined) return;
  const place = app.editor.place(
    files.length === 1
      ? `Saving ${first.name}…`
      : `Saving ${String(files.length)} files…`,
  );
  if (place === null) return;
  const written: string[] = [];
  const paths: string[] = [];
  for (const file of files) {
    try {
      const { path, href } = await app.files.save(file, { page: page.id });
      paths.push(path);
      written.push(markdownFor(file.name, path, href));
    } catch (error) {
      app.ui.notice({
        title: `Could not save ${file.name}`,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (written.length === 0) place.release();
  else if (!place.insert(written.join("\n\n"))) {
    app.ui.notice({
      title: "Saved, but not added to the page",
      detail: `The place for it is gone. Find it at ${paths.join(", ")}.`,
    });
  }
}

function pickFiles(accept: string, take: (files: File[]) => void): void {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = accept;
  input.hidden = true;
  input.addEventListener("change", () => {
    input.remove();
    take([...(input.files ?? [])]);
  });
  input.addEventListener("cancel", () => {
    input.remove();
  });
  document.body.append(input);
  input.click();
}

export function addFileInserting(app: App): void {
  app.editor.onFiles(({ files }) => {
    void insertFiles(app, files);
    return true;
  });
  for (const { id, name, icon, keywords, accept } of [
    {
      id: "image",
      name: "Image",
      icon: "image",
      keywords: "picture photo screenshot upload",
      accept: pictures,
    },
    {
      id: "file",
      name: "File",
      icon: "attach",
      keywords: "attachment upload pdf document",
      accept: "",
    },
  ]) {
    app.commands.add({
      id,
      name,
      icon,
      keywords,
      slash: true,
      when: ({ page }) => !!page?.canEdit,
      run() {
        pickFiles(accept, (files) => void insertFiles(app, files));
      },
    });
  }
}
