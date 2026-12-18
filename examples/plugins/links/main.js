function relativeHref(fromPath, toPath) {
  const fromParts = fromPath.split("/").slice(0, -1);
  const toParts = toPath.split("/");
  let common = 0;
  while (
    common < fromParts.length &&
    common < toParts.length - 1 &&
    fromParts[common] === toParts[common]
  ) {
    common++;
  }
  const ups = fromParts.length - common;
  const rest = toParts.slice(common).join("/");
  return `${"../".repeat(ups)}${rest}`;
}

function encodeHref(path) {
  return path
    .split("/")
    .map((segment) =>
      encodeURIComponent(segment).replace(/[()]/g, (mark) =>
        mark === "(" ? "%28" : "%29",
      ),
    )
    .join("/");
}

function groupLinks(links) {
  const pages = [];
  const files = [];
  const websites = [];
  for (const link of links) {
    if ("external" in link.target) {
      websites.push(link);
    } else if (
      "page" in link.target ||
      (link.broken && /\.md$/i.test(link.target.file))
    ) {
      pages.push(link);
    } else {
      files.push(link);
    }
  }
  return [
    { title: "Pages", items: pages },
    { title: "Files", items: files },
    { title: "Websites", items: websites },
  ];
}

function renderLinkRow(app, link) {
  const li = document.createElement("li");
  li.className = "conotes-links-row";
  if ("external" in link.target) {
    const anchor = document.createElement("a");
    anchor.className = "conotes-links-item";
    anchor.href = link.target.external;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    const label = document.createElement("span");
    label.className = "conotes-links-label";
    label.textContent = link.text || link.target.external;
    const address = document.createElement("span");
    address.className = "conotes-links-address";
    address.textContent = link.target.external;
    anchor.append(label, address);
    li.append(anchor);
    return li;
  }

  const button = document.createElement("button");
  button.type = "button";
  button.className = "conotes-links-item";
  if (link.broken) {
    button.classList.add("is-broken");
    button.disabled = true;
  }
  const label = document.createElement("span");
  label.className = "conotes-links-label";
  label.textContent = link.text || link.href;
  button.append(label);

  if (link.broken) {
    const badge = document.createElement("span");
    badge.className = "conotes-links-broken";
    badge.textContent = "Broken";
    button.append(badge);
  } else if ("page" in link.target) {
    const pageId = link.target.page;
    button.addEventListener("click", () => app.pages.open(pageId));
  } else {
    const filePath = link.target.file;
    button.addEventListener("click", () => app.files.open(filePath));
  }
  li.append(button);
  return li;
}

function openPagePicker(app, onClose) {
  const active = app.pages.active();
  if (active === null || !active.canEdit) return () => {};
  const pages = app.pages.list();
  const dialog = document.createElement("dialog");
  dialog.className = "conotes-links-picker";
  dialog.setAttribute("aria-label", "Link to page");

  const header = document.createElement("div");
  header.className = "conotes-links-picker-head";
  const input = document.createElement("input");
  input.type = "search";
  input.className = "conotes-links-picker-input";
  input.placeholder = "Choose a page…";
  input.setAttribute("aria-label", "Filter pages");
  header.append(input);

  const list = document.createElement("ul");
  list.className = "conotes-links-picker-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Pages");

  dialog.append(header, list);
  const host = document.createElement("div");
  host.dataset.plugin = "links";
  host.append(dialog);
  document.body.append(host);

  let selected = 0;
  let visible = pages;

  function close() {
    if (dialog.open) dialog.close();
    host.remove();
    onClose();
  }

  function insert(page) {
    const href = encodeHref(relativeHref(active.path, page.path));
    const selection = app.editor.selection();
    const label =
      selection !== null && selection.text.trim() !== ""
        ? selection.text
        : page.title;
    close();
    const text = label.replace(/\s+/g, " ").replace(/[\\[\]*_`]/g, "\\$&");
    app.editor.insert(`[${text}](${href})`);
  }

  function render() {
    const query = input.value.trim().toLowerCase();
    visible = pages.filter(
      (page) =>
        query === "" ||
        page.title.toLowerCase().includes(query) ||
        page.path.toLowerCase().includes(query),
    );
    if (selected >= visible.length) selected = Math.max(0, visible.length - 1);
    list.replaceChildren();
    if (visible.length === 0) {
      const empty = document.createElement("li");
      empty.className = "conotes-links-empty";
      empty.setAttribute("role", "option");
      empty.setAttribute("aria-disabled", "true");
      empty.textContent = "No matching pages.";
      list.append(empty);
      return;
    }
    visible.forEach((page, index) => {
      const item = document.createElement("li");
      item.setAttribute("role", "presentation");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "conotes-links-picker-option";
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(index === selected));
      if (index === selected) button.classList.add("is-selected");
      const title = document.createElement("span");
      title.textContent = page.title;
      const path = document.createElement("span");
      path.className = "conotes-links-address";
      path.textContent = page.path;
      button.append(title, path);
      button.addEventListener("click", () => insert(page));
      item.append(button);
      list.append(item);
    });
  }

  input.addEventListener("input", () => {
    selected = 0;
    render();
  });

  dialog.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && visible.length > 0) {
      event.preventDefault();
      selected = (selected + 1) % visible.length;
      render();
    } else if (event.key === "ArrowUp" && visible.length > 0) {
      event.preventDefault();
      selected = (selected - 1 + visible.length) % visible.length;
      render();
    } else if (event.key === "Enter" && visible[selected] !== undefined) {
      event.preventDefault();
      insert(visible[selected]);
    }
  });

  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });

  render();
  dialog.showModal();
  input.focus();
  return close;
}

export default function activate(app) {
  let closePicker = null;
  const openPicker = () => {
    closePicker?.();
    closePicker = openPagePicker(app, () => {
      closePicker = null;
    });
  };

  const stopCommand = app.commands.add({
    id: "insert-page-link",
    name: "Link to page",
    icon: "link",
    keywords: "link page reference",
    hotkey: "Mod+Shift+L",
    slash: true,
    when(context) {
      return context.page !== null && context.page.canEdit;
    },
    run() {
      openPicker();
    },
  });

  const stopPanel = app.ui.addPanel({
    id: "links",
    name: "Links",
    icon: "link",
    mount(element) {
      const root = document.createElement("div");
      root.className = "conotes-links-panel";
      element.append(root);
      let version = 0;
      let mounted = true;

      async function refresh() {
        const turn = ++version;
        const active = app.pages.active();
        if (active === null) {
          root.replaceChildren();
          const empty = document.createElement("p");
          empty.className = "conotes-links-empty";
          empty.textContent = "Open a page to see its links.";
          root.append(empty);
          return;
        }
        const links = await app.pages.links(active.id).catch(() => null);
        if (links === null || !mounted || turn !== version) return;
        root.replaceChildren();
        if (links.length === 0) {
          const empty = document.createElement("p");
          empty.className = "conotes-links-empty";
          empty.textContent = "No links on this page.";
          root.append(empty);
          return;
        }
        for (const group of groupLinks(links)) {
          if (group.items.length === 0) continue;
          const section = document.createElement("section");
          section.className = "conotes-links-group";
          const heading = document.createElement("h3");
          heading.className = "conotes-links-heading";
          heading.textContent = `${group.title} (${String(group.items.length)})`;
          const ul = document.createElement("ul");
          ul.className = "conotes-links-list";
          for (const link of group.items) ul.append(renderLinkRow(app, link));
          section.append(heading, ul);
          root.append(section);
        }
      }

      const stops = [
        app.on("page.active", () => void refresh()),
        app.on("page.edited", (id) => {
          if (app.pages.active()?.id === id) void refresh();
        }),
        app.on("page.created", () => void refresh()),
        app.on("page.removed", () => void refresh()),
        app.on("page.renamed", () => void refresh()),
        app.on("page.moved", () => void refresh()),
      ];
      void refresh();
      return () => {
        mounted = false;
        for (const stop of stops) stop();
        root.remove();
      };
    },
  });

  return () => {
    closePicker?.();
    stopCommand();
    stopPanel();
  };
}
