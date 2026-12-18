import type { Store } from "../state/store";
import { createStore } from "../state/store";
import type { App, Command, CommandInfo, Context, Dispose } from "./api";

export const reservedShiftHotkeys: ReadonlySet<string> = new Set(
  "abcdfghijmnoprstuvwz".split(""),
);
function normalize(key: string) {
  const hotkey = key
    .toLowerCase()
    .replace(/^(cmd|ctrl|meta|control|cmdorctrl)\+/, "mod+");
  if (
    !/^mod\+(?:[jk]|shift\+[a-z0-9])$/.test(hotkey) ||
    (hotkey.startsWith("mod+shift+") &&
      reservedShiftHotkeys.has(hotkey.slice(-1)))
  )
    throw new Error("Unsupported or reserved hotkey: " + key);
  return hotkey;
}
export function commands(
  context: () => Context,
  track: (dispose: Dispose) => Dispose,
): {
  api: App["commands"];
  items: Store<readonly Command[]>;
  keydown: (event: KeyboardEvent) => void;
} {
  const items = createStore<readonly Command[]>([]);
  function enabled(item: Command, now: Context) {
    try {
      return item.when?.(now) ?? true;
    } catch {
      return false;
    }
  }
  const api: App["commands"] = {
    add(command) {
      const item = { ...command };
      if (items.get().some((c) => c.id === item.id))
        throw new Error("Command already registered: " + item.id);
      if (item.hotkey) {
        const key = normalize(item.hotkey);
        const owner = items
          .get()
          .find((c) => c.hotkey && normalize(c.hotkey) === key);
        if (owner)
          throw new Error(
            "Hotkey already taken: " + item.hotkey + " by " + owner.id,
          );
      }
      items.update((all) => [...all, item]);
      return track(() => {
        items.update((all) => all.filter((c) => c !== item));
      });
    },
    list() {
      const now = context();
      return items
        .get()
        .filter((item) => enabled(item, now))
        .map((item): CommandInfo => {
          const info: CommandInfo = { id: item.id, name: item.name };
          if (item.icon !== undefined) info.icon = item.icon;
          if (item.slash !== undefined) info.slash = item.slash;
          if (item.hotkey !== undefined) info.hotkey = item.hotkey;
          if (item.keywords !== undefined) info.keywords = item.keywords;
          return info;
        });
    },
    run(id) {
      const item = items.get().find((c) => c.id === id);
      const now = context();
      if (!item || !enabled(item, now)) return false;
      try {
        void Promise.resolve(item.run(now)).catch(console.error);
        return true;
      } catch (error) {
        console.error(error);
        return false;
      }
    },
  };
  function keydown(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.metaKey === event.ctrlKey
    )
      return;
    const key =
      "mod+" +
      (event.shiftKey ? "shift+" : "") +
      (/^Digit[0-9]$/.test(event.code)
        ? event.code.slice(-1)
        : event.key.toLowerCase());
    const item = items
      .get()
      .find((c) => c.hotkey && normalize(c.hotkey) === key);
    if (item && api.run(item.id)) event.preventDefault();
  }
  return { api, items, keydown };
}
