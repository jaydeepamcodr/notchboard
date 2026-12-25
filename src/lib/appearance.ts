import { useEffect, useState } from "react";
import type { Appearance } from "./types";

const system = window.matchMedia("(prefers-color-scheme: dark)");

export function applyAppearance(mode: Appearance): boolean {
  const dark = mode === "system" ? system.matches : mode === "dark";
  document.documentElement.classList.toggle("dark", dark);
  return dark;
}

/** Keeps the page in the chosen mode and returns whether it is dark right now. */
export function useAppearance(mode: Appearance = "system"): boolean {
  const [dark, setDark] = useState(() => applyAppearance(mode));
  useEffect(() => {
    const sync = () => setDark(applyAppearance(mode));
    sync();
    system.addEventListener("change", sync);
    return () => system.removeEventListener("change", sync);
  }, [mode]);
  return dark;
}
