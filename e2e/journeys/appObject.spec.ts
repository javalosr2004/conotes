import { editor, openApp, pageTitle } from "../support/app";
import { expect, test } from "../support/test";

interface Note {
  id: string;
  title: string;
}
interface App {
  apiVersion: number;
  pages: {
    list(): Note[];
    read(id: string): Promise<string>;
    links(id: string): Promise<unknown[]>;
    create(input: { title: string }): Promise<Note>;
    open(id: string): void;
  };
  files: {
    list(): { kind: string; path: string }[];
    url(path: string): string;
  };
  on(event: "page.created", listener: (note: Note) => void): () => void;
  editor: {
    insert(text: string): boolean;
    selection(): { pageId: string } | null;
  };
  commands: {
    add(item: {
      id: string;
      name: string;
      slash: boolean;
      run(): void;
    }): () => void;
  };
  blocks: {
    add(item: {
      languages: string[];
      create(doc: Document): {
        element: HTMLElement;
        show(source: string): null;
        destroy(): void;
      };
    }): () => void;
  };
  ui: {
    addPanel(item: {
      id: string;
      name: string;
      icon: string;
      mount(host: HTMLElement): () => void;
    }): () => void;
    openPanel(id: string): void;
  };
  agents: {
    list(): unknown[];
    start(input: { text: string }): string;
    chats(): { id: string }[];
  };
}

declare global {
  interface Window {
    conotesTestApp: App;
  }
}

test("the workspace app drives pages, files, commands, blocks, panels and chats", async ({
  page,
}) => {
  await openApp(page);
  const result = await page.evaluate(async () => {
    const app = window.conotesTestApp;
    const garden = app.pages.list().find((item) => item.title === "Garden");
    const image = app.files.list().find((item) => item.kind === "image");
    if (!garden || !image) throw new Error("Missing notebook entries");
    const markdown = await app.pages.read(garden.id);
    const created: string[] = [];
    const off = app.on("page.created", (item) => created.push(item.id));
    const note = await app.pages.create({ title: "Observations" });
    off();
    app.pages.open(note.id);
    return {
      version: app.apiVersion,
      body: markdown,
      url: app.files.url(image.path),
      created,
      id: note.id,
    };
  });
  expect(result.version).toBe(1);
  expect(result.body).toContain("Three raised beds");
  expect(result.url).toContain("beds.svg");
  expect(result.created).toEqual([result.id]);
  await expect(pageTitle(page)).toHaveText("Observations");
  await editor(page).click();
  await page.evaluate(() => {
    const app = window.conotesTestApp;
    app.commands.add({
      id: "greet",
      name: "Greet visitor",
      slash: true,
      run() {
        app.editor.insert("Say [Hello](Garden.md)");
      },
    });
  });
  await page.keyboard.type("/greet");
  await expect(page.getByText("Greet visitor", { exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toHaveText("Say Hello");
  const links = await page.evaluate(async () => {
    const app = window.conotesTestApp;
    const selected = app.editor.selection();
    if (!selected) throw new Error("Missing selection");
    return app.pages.links(selected.pageId);
  });
  expect(links[0]).toMatchObject({ text: "Hello", broken: false });
  await page.keyboard.press("ControlOrMeta+k");
  await page
    .getByRole("combobox", { name: "Search pages" })
    .fill("Greet visitor");
  await expect(
    page.getByRole("option", { name: "Greet visitor" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Search" })).toHaveCount(0);
  await page.evaluate(() => {
    const app = window.conotesTestApp;
    app.editor.insert("```sample\nhello\n```");
    const remove = app.blocks.add({
      languages: ["sample"],
      create(doc) {
        const element = doc.createElement("strong");
        return {
          element,
          show(source) {
            element.textContent = "Rendered " + source;
            return null;
          },
          destroy: () => undefined,
        };
      },
    });
    app.ui.addPanel({
      id: "custom",
      name: "Custom",
      icon: "star",
      mount(host) {
        host.textContent = "Extension panel";
        return remove;
      },
    });
    app.ui.openPanel("custom");
  });
  await expect(page.getByText("Rendered hello")).toBeVisible();
  await expect(page.getByText("Extension panel")).toBeVisible();
  await page.getByRole("button", { name: "Chats", exact: true }).click();
  await expect(page.getByText("Rendered hello")).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.conotesTestApp.agents.list().length))
    .toBeGreaterThan(0);
  const chat = await page.evaluate(() =>
    window.conotesTestApp.agents.start({ text: "Hello" }),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.conotesTestApp.agents.chats().map((item) => item.id),
      ),
    )
    .toContain(chat);
});

test("at 390 the panel row scrolls and opening it focuses a tab", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openApp(page);
  await page.evaluate(() => {
    const { ui } = window.conotesTestApp;
    for (const name of ["Links", "Images", "Word count"])
      ui.addPanel({
        id: name,
        name,
        icon: "link",
        mount(host) {
          host.textContent = `${name} panel`;
          return () => undefined;
        },
      });
    ui.openPanel("Images");
  });
  await expect(page.getByText("Images panel")).toBeVisible();
  await expect(page.getByRole("button", { name: "Chats" })).toBeFocused();
  await page.getByRole("button", { name: "Word count" }).click();
  await expect(page.getByText("Word count panel")).toBeVisible();
});
