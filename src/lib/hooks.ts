import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { getSettings, licenseStatus, setSettings as saveSettings } from "./api";
import { onLicense, onSettings, subscribeAll } from "./events";
import type { LicenseStatus, Settings } from "./types";

/** Live settings plus an updater that saves a modified copy. */
export function useSettings() {
  const [settings, setLocal] = useState<Settings | null>(null);
  const latest = useRef<Settings | null>(null);

  useEffect(() => {
    getSettings().then((s) => {
      latest.current = s;
      setLocal(s);
    });
    return subscribeAll([
      onSettings((s) => {
        latest.current = s;
        setLocal(s);
      }),
    ]);
  }, []);

  const update = useCallback(async (change: (draft: Settings) => void) => {
    if (!latest.current) return;
    const draft = structuredClone(latest.current);
    change(draft);
    latest.current = draft;
    setLocal(draft);
    const saved = await saveSettings(draft);
    latest.current = saved;
    setLocal(saved);
  }, []);

  return { settings, update };
}

export function useLicense() {
  const [license, setLicense] = useState<LicenseStatus | null>(null);
  useEffect(() => {
    licenseStatus().then(setLicense);
    return subscribeAll([onLicense(setLicense)]);
  }, []);
  return license;
}

/** Re-render every `ms` (for ages and countdowns). */
export function useTick(ms: number, enabled = true) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => setN((n) => n + 1), ms);
    return () => window.clearInterval(id);
  }, [ms, enabled]);
}

/** Makes a textarea as tall as its text (up to `max`), easing between heights. */
export function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, value: string, max = Infinity) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Empty, or hidden (nothing to measure): fall back to the CSS size.
    if (!el.value || el.offsetParent === null) {
      el.style.height = "";
      return;
    }
    const from = el.style.height || `${el.offsetHeight}px`;
    el.style.height = "auto";
    const to = `${Math.min(el.scrollHeight, max)}px`;
    if (from && from !== to) {
      el.style.height = from;
      void el.offsetHeight;
    }
    el.style.height = to;
  }, [ref, value, max]);
}
