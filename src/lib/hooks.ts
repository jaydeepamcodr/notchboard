import { useCallback, useEffect, useRef, useState } from "react";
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
