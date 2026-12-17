import { connectSocket } from "./socketClient";
import type { SocketClient } from "./socketClient";

export function openBrowserSocket(key: string | null): SocketClient {
  const scheme = window.location.protocol === "https:" ? "wss" : "ws";
  return connectSocket({
    url: `${scheme}://${window.location.host}/socket`,
    clientId: crypto.randomUUID(),
    createSocket: (url, on) => {
      const socket = new WebSocket(url);
      socket.onopen = () => {
        if (key !== null) {
          socket.send(JSON.stringify({ v: 1, type: "local.key", key }));
        }
        on.open();
      };
      socket.onclose = (event) => {
        on.close(event.code);
      };
      socket.onmessage = (event) => {
        on.message(event.data);
      };
      return socket;
    },
    retryDelays: [250, 500, 1000, 2000, 4000],
    schedule: (run, delay) => {
      const timer = setTimeout(run, delay);
      return () => {
        clearTimeout(timer);
      };
    },
    onBadMessage: (data) => {
      console.error("CoNotes received a message it does not understand", data);
    },
  });
}
