import "./inbox.css";
import { plainMentions } from "@conotes/core";
import { useState } from "react";
import type { ReactElement } from "react";
import type { MenuItem } from "../menus/Menu";
import { MenuButton } from "../menus/MenuButton";
import { Icon } from "../ui/icons";
import { entryById } from "../workspace/pageTree";
import type { Workspace } from "../workspace/workspace";
import { useWorkspace } from "../workspace/WorkspaceContext";
import {
  askForNotices,
  mayAskForNotices,
  noticesOn,
  stopNotices,
} from "./browserNotices";
import { openInboxItem } from "./inboxActions";
import type { InboxEntry } from "./inboxState";
import { useInbox, waitingCount } from "./inboxState";

function words(workspace: Workspace, entry: InboxEntry): [string, string] {
  const { item } = entry;
  switch (item.kind) {
    case "asking":
      return [item.title, item.text];
    case "job":
      return [`${item.job} ${item.failed ? "failed" : "finished"}`, item.title];
    case "mention":
    case "reply": {
      const page =
        entryById(workspace.state.get(), item.pageId)?.title ?? "A page";
      const did = item.kind === "mention" ? "mentioned you" : "replied";
      return [`${item.by} ${did} · ${page}`, plainMentions(item.text)];
    }
  }
}

function sectionOf(entry: InboxEntry): string {
  if (entry.item.kind === "asking") return "Needs your answer";
  return entry.unread ? "New" : "Earlier";
}

function itemsOf(
  workspace: Workspace,
  entries: readonly InboxEntry[],
  refresh: () => void,
): MenuItem[] {
  const items: MenuItem[] = entries.map((entry) => {
    const [label, detail] = words(workspace, entry);
    return {
      id: entry.item.id,
      label,
      detail,
      unread: entry.unread,
      icon:
        entry.item.kind === "asking" || entry.item.kind === "job"
          ? "chat"
          : "comment",
      section: sectionOf(entry),
      onSelect: () => {
        openInboxItem(workspace, entry.item);
      },
    };
  });
  if (items.length === 0) {
    items.push({
      id: "empty",
      label: "Nothing needs you",
      disabled: true,
      onSelect: () => undefined,
    });
  }
  if (noticesOn()) {
    items.push({
      id: "notices-off",
      label: "Stop browser notifications",
      icon: "bell",
      section: "This browser",
      onSelect: () => {
        stopNotices();
        refresh();
      },
    });
  } else if (mayAskForNotices()) {
    items.push({
      id: "notices-on",
      label: "Notify me when this tab is hidden",
      icon: "bell",
      section: "This browser",
      onSelect: () => {
        void askForNotices().then(refresh);
      },
    });
  }
  return items;
}

export function InboxButton(): ReactElement {
  const workspace = useWorkspace();
  const entries = useInbox((inbox) => inbox.entries);
  const count = useInbox(waitingCount);
  const [, setAsked] = useState(0);
  const label = count === 0 ? "Inbox" : `Inbox, ${String(count)} new`;
  return (
    <MenuButton
      label={label}
      className="button icon inbox-button"
      menuClassName="menu inbox-menu"
      placement="bottom-end"
      items={itemsOf(workspace, entries, () => {
        setAsked((asked) => asked + 1);
      })}
    >
      <Icon name="bell" />
      {count > 0 && (
        <span className="inbox-count" aria-hidden="true">
          {count > 9 ? "9+" : count}
        </span>
      )}
    </MenuButton>
  );
}
