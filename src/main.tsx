import OBR from "@owlbear-rodeo/sdk";
import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { registerContextMenu } from "./obr";
import "./style.css";

/** The SDK only works inside Owlbear Rodeo, and only once it reports ready. */
function PluginGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!OBR.isAvailable) return;
    OBR.onReady(() => {
      registerContextMenu();
      OBR.theme.getTheme().then((theme) => applyTheme(theme.mode));
      OBR.theme.onChange((theme) => applyTheme(theme.mode));
      setReady(true);
    });
  }, []);

  if (!OBR.isAvailable) {
    return <p className="notice">Open this extension inside Owlbear Rodeo.</p>;
  }
  return ready ? <>{children}</> : null;
}

function applyTheme(mode: "DARK" | "LIGHT") {
  document.documentElement.dataset.theme = mode.toLowerCase();
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <PluginGate>
    <App />
  </PluginGate>,
);
