import type { PlacesChange, PlacesShown, PlacesView } from "@conotes/protocol";
import { useCallback, useEffect, useState } from "react";
import type { SocketClient } from "../connection/socketClient";
import { askPlaces } from "../home/homeApi";
import type { PickFor } from "./placesWhere";

export interface Places {
  view: PlacesView | null;
  problem: string | null;
  madeDefault: boolean;
  apply: (change: PlacesChange) => Promise<string | null>;
}

function useOnReturn(again: () => void): void {
  useEffect(() => {
    const seen = (): void => {
      if (document.visibilityState === "visible") again();
    };
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", seen);
    return () => {
      window.removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [again]);
}

export function usePlaces(scope: PickFor): Places {
  const key = JSON.stringify(scope);
  const [state, setState] = useState<{
    key: string;
    view: PlacesView | null;
    problem: string | null;
    madeDefault: boolean;
  }>({ key, view: null, problem: null, madeDefault: false });

  const ask = useCallback(
    async (change: PlacesChange | null): Promise<string | null> => {
      const request = { ...scope, pages: [...scope.pages], change };
      return askPlaces(request).then((answer) => {
        setState((before) =>
          answer.kind === "shown"
            ? {
                key,
                view: answer.view,
                problem: null,
                madeDefault: answer.madeDefault,
              }
            : change === null
              ? { ...before, key, problem: answer.message }
              : before,
        );
        return answer.kind === "shown" ? null : answer.message;
      });
    },
    [key, scope],
  );

  const refresh = useCallback(() => {
    void ask(null);
  }, [ask]);
  useEffect(refresh, [refresh]);
  useOnReturn(refresh);

  const current = state.key === key ? state : null;
  return {
    view: current?.view ?? null,
    problem: current?.problem ?? null,
    madeDefault: current?.madeDefault ?? false,
    apply: ask,
  };
}

export function useShownPlaces(
  client: SocketClient,
  runtimeId: string | null,
  chatId: string,
  pages: readonly string[],
): PlacesShown | null {
  const key = JSON.stringify([runtimeId, chatId, pages]);
  const [shown, setShown] = useState<{
    key: string;
    answer: PlacesShown;
  } | null>(null);

  const ask = useCallback(() => {
    if (runtimeId === null) return;
    const requestId = crypto.randomUUID();
    const stop = client.onMessage((message) => {
      const answer =
        message.type === "places.shown" && message.requestId === requestId
          ? message.answer
          : message.type === "error" &&
              message.request === "places.show" &&
              message.id === requestId
            ? ({ kind: "failed", message: message.message } as const)
            : null;
      if (answer === null) return;
      stop();
      setShown({ key, answer });
    });
    client.send({
      type: "places.show",
      requestId,
      runtimeId,
      request: { chatId, pages: [...pages] },
    });
    return stop;
  }, [key, client, runtimeId, chatId, pages]);

  useEffect(ask, [ask]);
  useOnReturn(ask);
  return shown?.key === key ? shown.answer : null;
}
