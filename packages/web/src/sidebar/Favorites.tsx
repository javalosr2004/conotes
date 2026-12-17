import type { ReactElement } from "react";
import { PageEmoji } from "../ui/EntryIcon";
import { Icon } from "../ui/icons";
import { openEntry } from "../workspace/actions";
import { entryById } from "../workspace/pageTree";
import { useTabs, useTree, useWorkspace } from "../workspace/WorkspaceContext";

export function Favorites({
  onNavigate,
}: {
  onNavigate: () => void;
}): ReactElement | null {
  const workspace = useWorkspace();
  const tree = useTree();
  const activeId = useTabs((tabs) => tabs.active);
  const entries = tree.favorites.flatMap((id) => entryById(tree, id) ?? []);
  if (entries.length === 0) return null;
  return (
    <section className="sidebar-section" aria-labelledby="favorites-label">
      <h2 id="favorites-label" className="sidebar-label">
        Favorites
      </h2>
      <ul className="favorites">
        {entries.map((entry) => (
          <li key={entry.path}>
            <button
              type="button"
              className="button sidebar-link"
              aria-current={entry.id === activeId ? "page" : undefined}
              onClick={() => {
                openEntry(workspace, entry);
                onNavigate();
              }}
            >
              {entry.icon === undefined ? (
                <Icon name="star" />
              ) : (
                <PageEmoji icon={entry.icon} />
              )}
              <span>{entry.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
