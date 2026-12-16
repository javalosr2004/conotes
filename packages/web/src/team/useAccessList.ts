import { useEffect, useState } from "react";
import type { ServerMessage } from "@conotes/protocol";
import type { Workspace } from "../workspace/workspace";

export type AccessList = Extract<ServerMessage, { type: "access.changed" }>;

export interface CreatedSecret {
  kind: "invitation" | "link";
  id: string;
  token: string;
}

export function useAccessList(workspace: Workspace): {
  list: AccessList | null;
  created: CreatedSecret | null;
} {
  const [list, setList] = useState<AccessList | null>(null);
  const [created, setCreated] = useState<CreatedSecret | null>(null);
  useEffect(() => {
    const { client } = workspace;
    const ask = (): void => {
      client.send({ type: "access.list" });
    };
    const stopMessages = client.onMessage((message) => {
      if (message.type === "access.changed") setList(message);
      if (message.type === "invitation.created") {
        setCreated({
          kind: "invitation",
          id: message.invitationId,
          token: message.token,
        });
      }
      if (message.type === "link.created") {
        setCreated({ kind: "link", id: message.linkId, token: message.token });
      }
    });
    const stopOpen = client.onOpen(ask);
    if (client.isOpen()) ask();
    return () => {
      stopMessages();
      stopOpen();
    };
  }, [workspace]);
  return { list, created };
}
