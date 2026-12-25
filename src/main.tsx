import React from "react";
import ReactDOM from "react-dom/client";
import NotchApp from "./windows/notch/NotchApp";
import OnboardingApp from "./windows/onboarding/OnboardingApp";
import SettingsApp from "./windows/settings/SettingsApp";
import { applyAppearance } from "./lib/appearance";
import { isTauri } from "./lib/tauri";
import "./styles/globals.css";

const route = window.location.hash.replace(/^#\/?/, "").split("/")[0] || "notch";

applyAppearance("system");
if (!isTauri) document.body.classList.add("browser-preview");
document.body.classList.add(`window-${route}`);

function App() {
  switch (route) {
    case "settings":
      return <SettingsApp />;
    case "onboarding":
      return <OnboardingApp />;
    default:
      return <NotchApp />;
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
