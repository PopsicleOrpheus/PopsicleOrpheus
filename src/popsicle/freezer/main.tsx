import React from "react";
import ReactDOM from "react-dom/client";
import Freezer from "./Freezer";
// The bar's own drawings (surprises, the season's effects) replay here.
import "@/popsicle/bar/bar.css";
import "./freezer.css";
import "@/i18n";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Freezer />
  </React.StrictMode>,
);
