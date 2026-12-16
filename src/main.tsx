import OBR, { Theme } from "@owlbear-rodeo/sdk";
import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "./style.css";

/** The SDK only works inside Owlbear Rodeo, and only once it reports ready. */
function PluginGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!OBR.isAvailable) return;
    OBR.onReady(() => {
      OBR.theme.getTheme().then(applyTheme);
      OBR.theme.onChange(applyTheme);
      setReady(true);
    });
  }, []);

  if (!OBR.isAvailable) {
    return <p className="notice">Open this extension inside Owlbear Rodeo.</p>;
  }
  return ready ? <>{children}</> : null;
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme.mode.toLowerCase();
  // The sticky step controls need a solid backdrop that matches the popover.
  root.style.setProperty("--paper", theme.background.paper);
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <PluginGate>
    <App />
  </PluginGate>,
);
