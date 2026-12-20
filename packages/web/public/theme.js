(() => {
  const { document } = globalThis;
  try {
    const saved = JSON.parse(localStorage.getItem("conotes.theme") || "null");
    const choice = saved?.choice;
    const custom = choice === "custom" ? saved.custom : null;
    const light =
      choice === "light" ||
      custom?.base === "light" ||
      (choice === "system" &&
        globalThis.matchMedia("(prefers-color-scheme: light)").matches);
    const root = document.documentElement;
    const scheme = light ? "light" : "dark";
    root.dataset.theme = scheme;
    const paper = custom?.tokens?.["--paper"];
    root.style.backgroundColor = light ? "#faf8f3" : "#0c0c0c";
    if (typeof paper === "string") root.style.backgroundColor = paper;
    document.querySelector('meta[name="color-scheme"]').content = scheme;
    document.querySelector('meta[name="theme-color"]').content =
      root.style.backgroundColor;
  } catch {
    return;
  }
})();
