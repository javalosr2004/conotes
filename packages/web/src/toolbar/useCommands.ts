import { useStore } from "../state/store";
import { commandIcon } from "../ui/icons";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { turnIntoItems } from "./commands";

export function useCommands(
  menu: "turn" | "insert" | "slash",
  query = "",
): {
  id: string;
  label: string;
  icon: ReturnType<typeof commandIcon>;
  onSelect: () => void;
}[] {
  const { runtime } = useWorkspace();
  useStore(runtime.items, (items) => items);
  const commands = runtime.app.commands;
  const words = query.trim().toLowerCase().split(/\s+/);
  return commands
    .list()
    .filter((item) => {
      if (!item.slash) return false;
      if (menu === "turn")
        return turnIntoItems.some((block) => block.id === item.id);
      if (menu === "insert") return item.id !== "paragraph";
      const text = (item.name + " " + (item.keywords ?? "")).toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .map((item) => ({
      id: item.id,
      label: item.name,
      icon: commandIcon(item.icon),
      onSelect: () => {
        commands.run(item.id);
      },
    }));
}
