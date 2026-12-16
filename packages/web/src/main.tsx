import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/source-serif-4/400.css";
import "@fontsource/source-serif-4/400-italic.css";
import "@fontsource/source-serif-4/500.css";
import "@fontsource/source-serif-4/600.css";
import "@fontsource/source-serif-4/600-italic.css";
import "./tokens.css";
import "./global.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { connectSocket } from "./connection/socketClient";

function start(root: HTMLElement): void {
  const scheme = window.location.protocol === "https:" ? "wss" : "ws";
  const client = connectSocket({
    url: `${scheme}://${window.location.host}/socket`,
    clientId: crypto.randomUUID(),
    createSocket: (url, on) => {
      const socket = new WebSocket(url);
      socket.onopen = on.open;
      socket.onclose = on.close;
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
  createRoot(root).render(
    <StrictMode>
      <App client={client} />
    </StrictMode>,
  );
}

const root = document.getElementById("root");
if (root !== null) start(root);
