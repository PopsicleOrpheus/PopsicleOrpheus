import React from "react";
import ReactDOM from "react-dom/client";
import Note from "./Note";
import "./note.css";
import "@/i18n";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Note />
  </React.StrictMode>,
);
