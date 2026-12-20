import React from "react";
import ReactDOM from "react-dom/client";
import { TrayWindow } from "./TrayWindow";
import { getStoredTheme, applyTheme } from "@/lib/utils/theme";
import "@/App.css";
import "@/components/onboarding/screens/tryit.css";
import "./tray.css";
import "@/i18n";

applyTheme(getStoredTheme());

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <TrayWindow />
  </React.StrictMode>,
);
