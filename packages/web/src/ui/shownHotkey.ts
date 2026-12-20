export function shownHotkey(hotkey: string): string {
  const mac = /Mac|iPhone|iPad/.test(navigator.userAgent);
  return hotkey
    .split("+")
    .map((key) => {
      if (key === "Mod") return mac ? "⌘" : "Ctrl";
      return mac && key === "Shift" ? "⇧" : key;
    })
    .join(mac ? "" : " ");
}
