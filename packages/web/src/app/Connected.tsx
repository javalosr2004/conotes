import { useEffect } from "react";
import type { ReactElement } from "react";
import type { Session } from "@conotes/protocol";
import { readSession } from "../accounts/accountApi";
import type { SocketClient } from "../connection/socketClient";
import type { HomeOpen } from "../home/Home";
import { App } from "./App";

export function Connected({
  client,
  session,
  onEnded,
  onSignOut,
  onHome,
}: {
  client: SocketClient;
  session: Exclude<Session, { kind: "signed-out" }>;
  onEnded: () => void;
  onSignOut: () => void;
  onHome: (open: HomeOpen) => void;
}): ReactElement {
  useEffect(() => {
    if (session.kind === "local") return;
    let checking = false;
    return client.status.subscribe(() => {
      const status = client.status.get();
      if (status === "ended") {
        onEnded();
      } else if (status === "offline" && !checking) {
        checking = true;
        readSession().then(
          (current) => {
            checking = false;
            if (current?.kind === "signed-out") onEnded();
          },
          () => {
            checking = false;
          },
        );
      }
    });
  }, [client, session, onEnded]);

  return (
    <App
      client={client}
      session={session}
      onSignOut={onSignOut}
      onHome={onHome}
    />
  );
}
