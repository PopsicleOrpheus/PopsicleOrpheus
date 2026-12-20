import React from "react";
import ReactDOM from "react-dom/client";
import Buddy from "./Buddy";
import "./buddy.css";
import "@/i18n";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Buddy />
  </React.StrictMode>,
);
