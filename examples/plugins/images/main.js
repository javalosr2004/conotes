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
  return `${"../".repeat(ups)}${toParts.slice(common).join("/")}`;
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

function altText(name) {
  return name.replace(/\.[^.]+$/, "").replace(/[[\]]/g, "");
}

function normalizedSize(value) {
  return value === "large" ? "large" : "small";
}

export default async function activate(app) {
  let size = "small";
  let favourites = new Set();
  const listeners = new Set();

  function notify() {
    for (const listener of listeners) listener();
  }

  async function loadPreferences() {
    size = normalizedSize(await app.storage.mine.get("size"));
    const entries = await app.storage.shared.entries();
    favourites = new Set(
      entries.filter(([, value]) => value === true).map(([key]) => key),
    );
    notify();
  }

  const stopMine = app.storage.mine.onChange((key, value) => {
    if (key === "size") {
      size = normalizedSize(value);
      notify();
    }
  });

  const stopShared = app.storage.shared.onChange((key, value) => {
    if (value === true) favourites.add(key);
    else favourites.delete(key);
    notify();
  });

  app.ui.setSettings((element) => {
    const root = document.createElement("fieldset");
    root.className = "conotes-images-settings";
    const legend = document.createElement("legend");
    legend.textContent = "Preview size";
    root.append(legend);

    const options = [
      { value: "small", label: "Small" },
      { value: "large", label: "Large" },
    ];
    const inputs = new Map();
    for (const option of options) {
      const label = document.createElement("label");
      label.className = "conotes-images-choice";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "conotes-images-size";
      input.value = option.value;
      input.checked = size === option.value;
      input.addEventListener("change", () => {
        if (!input.checked) return;
        size = option.value;
        notify();
        void app.storage.mine.set("size", option.value);
      });
      inputs.set(option.value, input);
      label.append(input, option.label);
      root.append(label);
    }

    const sync = () => {
      for (const [value, input] of inputs) input.checked = size === value;
    };
    listeners.add(sync);
    element.append(root);
    return () => {
      listeners.delete(sync);
      root.remove();
    };
  });

  const stopPanel = app.ui.addPanel({
    id: "images",
    name: "Images",
    icon: "image",
    mount(element) {
      const root = document.createElement("div");
      root.className = "conotes-images-panel";

      const controls = document.createElement("div");
      controls.className = "conotes-images-controls";
      const filter = document.createElement("input");
      filter.type = "search";
      filter.className = "conotes-images-filter";
      filter.placeholder = "Filter images…";
      filter.setAttribute("aria-label", "Filter images");

      const favOnlyButton = document.createElement("button");
      favOnlyButton.type = "button";
      favOnlyButton.className = "conotes-images-fav-toggle";
      favOnlyButton.textContent = "Favourites";
      favOnlyButton.setAttribute("aria-pressed", "false");

      controls.append(filter, favOnlyButton);

      const grid = document.createElement("div");
      grid.className = "conotes-images-grid";

      root.append(controls, grid);
      element.append(root);

      let onlyFavourites = false;

      function insertImage(file) {
        const active = app.pages.active();
        if (active === null || !active.canEdit) {
          app.ui.notice({
            title: "Images",
            detail: "Open an editable page to insert an image.",
          });
          return;
        }
        const href = encodeHref(relativeHref(active.path, file.path));
        app.editor.insert(`![${altText(file.name)}](${href})`);
      }

      async function toggleFavourite(path) {
        try {
          if (favourites.has(path)) await app.storage.shared.delete(path);
          else await app.storage.shared.set(path, true);
        } catch (error) {
          app.ui.notice({ title: "Images", detail: error.message });
        }
      }

      function render() {
        grid.dataset.size = size;
        favOnlyButton.setAttribute("aria-pressed", String(onlyFavourites));
        const query = filter.value.trim().toLowerCase();
        const images = app.files
          .list()
          .filter((file) => file.kind === "image")
          .filter(
            (file) =>
              (query === "" ||
                file.name.toLowerCase().includes(query) ||
                file.path.toLowerCase().includes(query)) &&
              (!onlyFavourites || favourites.has(file.path)),
          );
        grid.replaceChildren();
        if (images.length === 0) {
          const empty = document.createElement("p");
          empty.className = "conotes-images-empty";
          empty.textContent = onlyFavourites
            ? "No favourite images."
            : "No matching images.";
          grid.append(empty);
          return;
        }
        for (const file of images) {
          const card = document.createElement("div");
          card.className = "conotes-images-card";

          const pick = document.createElement("button");
          pick.type = "button";
          pick.className = "conotes-images-pick";
          pick.title = `Insert ${file.name}`;
          const img = document.createElement("img");
          img.className = "conotes-images-thumb";
          img.src = app.files.url(file.path);
          img.alt = "";
          img.loading = "lazy";
          const caption = document.createElement("span");
          caption.className = "conotes-images-name";
          caption.textContent = file.name;
          pick.append(img, caption);
          pick.addEventListener("click", () => insertImage(file));

          const star = document.createElement("button");
          star.type = "button";
          star.className = "conotes-images-star";
          const starred = favourites.has(file.path);
          star.setAttribute("aria-pressed", String(starred));
          star.setAttribute(
            "aria-label",
            starred
              ? `Remove ${file.name} from favourites`
              : `Add ${file.name} to favourites`,
          );
          star.textContent = starred ? "★" : "☆";
          star.addEventListener("click", () => toggleFavourite(file.path));

          card.append(pick, star);
          grid.append(card);
        }
      }

      filter.addEventListener("input", render);
      favOnlyButton.addEventListener("click", () => {
        onlyFavourites = !onlyFavourites;
        render();
      });

      listeners.add(render);
      const stopFiles = app.on("files.changed", render);
      render();
      return () => {
        listeners.delete(render);
        stopFiles();
        root.remove();
      };
    },
  });

  await loadPreferences();
  return () => {
    stopMine();
    stopShared();
    stopPanel();
  };
}
