import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/source-serif-4/400.css";
import "@fontsource/source-serif-4/400-italic.css";
import "@fontsource/source-serif-4/500.css";
import "@fontsource/source-serif-4/600.css";
import "@fontsource/source-serif-4/600-italic.css";
import "./tokens.css";
import "./global.css";
import { startTheme } from "./theme/theme";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Start } from "./app/Start";
import { takePickerHint } from "./places/pickers";

startTheme();
takePickerHint();

const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <Start />
    </StrictMode>,
  );
}
