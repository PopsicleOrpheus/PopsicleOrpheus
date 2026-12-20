import React from "react";
import ReactDOM from "react-dom/client";
import Bar from "./Bar";
import "./bar.css";
import "@/i18n";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Bar />
  </React.StrictMode>,
);
