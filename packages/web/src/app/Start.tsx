import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ReactElement } from "react";
import type { Session } from "@conotes/protocol";
import { AccountCard } from "../accounts/AccountCard";
import { readSession } from "../accounts/accountApi";
import { claimOpenCode, forgetLocalKey, localKey } from "../accounts/localKey";
import { InviteScreen } from "../accounts/InviteScreen";
import { PairScreen } from "../accounts/PairScreen";
import { routeOf, workspaceInPath, workspaceRoot } from "../accounts/routes";
import { SetupScreen } from "../accounts/SetupScreen";
import { ShareLinkScreen } from "../accounts/ShareLinkScreen";
import { SignInScreen } from "../accounts/SignInScreen";
import { openBrowserSocket } from "../connection/browserSocket";
import type { SocketClient } from "../connection/socketClient";
import { Home, homePath } from "../home/Home";
import { PlacesPage } from "../places/PlacesPage";
import { Starting } from "./Starting";

const Connected = lazy(() =>
  import("./Connected").then((module) => ({ default: module.Connected })),
);

type Boot =
  | { kind: "loading" }
  | { kind: "unreachable" }
  | {
      kind: "ready";
      session: Session;
      notice: string | null;
      client: SocketClient | null;
    };

function endedNotice(previous: Session): string {
  return previous.kind === "guest"
    ? "The link you opened was turned off. Ask for a new one, or sign in if you have an account."
    : "Your session ended. Sign in again to keep working.";
}

export function Start(): ReactElement {
  const [boot, setBoot] = useState<Boot>({ kind: "loading" });
  const [route, setRoute] = useState(() =>
    routeOf(window.location.pathname, window.location.hash),
  );
  const current = useRef<SocketClient | null>(null);

  const show = useCallback((session: Session | null, notice: string | null) => {
    current.current?.close();
    const local = session?.kind === "local";
    const atHome = local && workspaceInPath(window.location.pathname) === null;
    const key = local ? localKey() : null;
    const client =
      session === null ||
      session.kind === "signed-out" ||
      atHome ||
      (local && key === null)
        ? null
        : openBrowserSocket(key);
    current.current = client;
    setBoot(
      session === null
        ? { kind: "unreachable" }
        : { kind: "ready", session, notice, client },
    );
  }, []);

  const load = useCallback(
    (notice: string | null) => {
      claimOpenCode()
        .then(readSession)
        .then(
          (session) => {
            show(session, notice);
          },
          () => {
            show(null, null);
          },
        );
    },
    [show],
  );

  useEffect(() => {
    load(null);
  }, [load]);

  useEffect(() => {
    const opened = (): void => {
      if (window.location.hash.startsWith("#open=")) window.location.reload();
    };
    window.addEventListener("hashchange", opened);
    return () => {
      window.removeEventListener("hashchange", opened);
    };
  }, []);

  const localSession =
    boot.kind === "ready" && boot.session.kind === "local"
      ? boot.session
      : null;
  useEffect(() => {
    if (localSession === null) return;
    const moved = (): void => {
      show(localSession, null);
    };
    window.addEventListener("popstate", moved);
    return () => {
      window.removeEventListener("popstate", moved);
    };
  }, [localSession, show]);

  const enter = (session: Session, path: string): void => {
    window.history.replaceState(null, "", path);
    setRoute({ kind: "app" });
    show(session, null);
  };

  if (boot.kind === "loading") return <Starting />;
  if (boot.kind === "unreachable") {
    return (
      <AccountCard
        title="CoNotes is not reachable"
        lead="The server did not answer."
      >
        <button
          type="button"
          className="button primary"
          onClick={() => {
            load(null);
          }}
        >
          Try again
        </button>
      </AccountCard>
    );
  }
  const { session, notice, client } = boot;
  if (route.kind === "invite") {
    return (
      <InviteScreen
        token={route.token}
        session={session}
        onSession={(next) => {
          show(next, null);
        }}
        onJoined={(workspaceId) => {
          window.history.replaceState(null, "", workspaceRoot(workspaceId));
          setRoute({ kind: "app" });
          load(null);
        }}
      />
    );
  }
  if (route.kind === "pair") {
    return (
      <PairScreen
        code={route.code}
        session={session}
        onSession={(next) => {
          show(next, null);
        }}
        onOpen={(workspaceId) => {
          enter(session, workspaceRoot(workspaceId));
        }}
      />
    );
  }
  if (route.kind === "share") {
    return (
      <ShareLinkScreen
        linkId={route.linkId}
        token={route.token}
        session={session}
        onJoined={(guest) => {
          enter(
            guest,
            guest.kind === "guest" ? workspaceRoot(guest.workspaceId) : "/",
          );
        }}
      />
    );
  }
  if (route.kind === "places" && session.kind === "local") {
    return <PlacesPage command={session.command} />;
  }
  if (session.kind === "local" && client === null) {
    return (
      <Home
        command={session.command}
        onOpen={(workspaceId) => {
          window.history.pushState(null, "", workspaceRoot(workspaceId));
          show(session, null);
        }}
      />
    );
  }
  if (session.kind === "signed-out" || client === null) {
    return session.kind === "signed-out" && session.setupNeeded ? (
      <SetupScreen
        code={route.kind === "setup" ? route.code : ""}
        onDone={(owner) => {
          enter(owner, "/");
        }}
      />
    ) : (
      <SignInScreen
        notice={notice}
        onSignedIn={(user) => {
          enter(user, route.kind === "setup" ? "/" : window.location.pathname);
        }}
      />
    );
  }
  return (
    <Suspense fallback={<Starting />}>
      <Connected
        key={client.clientId}
        client={client}
        session={session}
        onEnded={() => {
          if (session.kind === "local") forgetLocalKey();
          readSession().then(
            (next) => {
              show(
                next,
                next?.kind === "signed-out" ? endedNotice(session) : null,
              );
            },
            () => undefined,
          );
        }}
        onHome={(open) => {
          window.history.pushState(null, "", homePath(open));
          show(session, null);
        }}
        onSignOut={() => {
          client.close();
          void fetch("/api/sign-out", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          }).finally(() => {
            window.history.replaceState(null, "", "/");
            load("You signed out.");
          });
        }}
      />
    </Suspense>
  );
}
