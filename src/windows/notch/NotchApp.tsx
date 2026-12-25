import { useCallback, useEffect, useRef, useState } from "react";
import { getGeometry, getItems, getReminder, lockState, shelfClose } from "../../lib/api";
import { useAppearance } from "../../lib/appearance";
import * as bus from "../../lib/bus";
import { onConfirm, onFullscreen, onGeometry, onItemsChanged, onLock, onReminder, onShelfClose, onShelfOpen, subscribeAll } from "../../lib/events";
import { useLicense, useSettings } from "../../lib/hooks";
import { isTauri } from "../../lib/tauri";
import type { ConfirmPayload, Geometry, OpenVia, Reminder } from "../../lib/types";
import NotchShape from "./NotchShape";
import PreviewControls, { PREVIEW_NOTCH } from "./PreviewControls";

export type Shown = ConfirmPayload & { id: number };
export interface ShelfOpen {
  via: OpenVia;
  count: number;
  /** Opened on this pocket because of the app in front. */
  pocket?: string;
  app?: string;
}

const SENSITIVE_EXTRA_MS = 1000;

export default function NotchApp() {
  const { settings } = useSettings();
  const license = useLicense();
  const dark = useAppearance(settings?.general.appearance);
  const [geometry, setGeometry] = useState<Geometry>(PREVIEW_NOTCH);
  const [shown, setShown] = useState<Shown | null>(null);
  const [shelf, setShelf] = useState<ShelfOpen | null>(null);
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const [locked, setLocked] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [badge, setBadge] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const opens = useRef(0);
  const durationMs = settings?.confirm.durationMs ?? 1500;

  const show = useCallback(
    (p: ConfirmPayload) => {
      setShown({ ...p, id: Date.now() });
      window.clearTimeout(timer.current);
      const extra = p.kind === "sensitive" ? SENSITIVE_EXTRA_MS : 0;
      timer.current = window.setTimeout(() => setShown(null), durationMs + extra);
    },
    [durationMs],
  );

  const openShelf = useCallback((via: OpenVia, pocket?: string | null, app?: string | null) => {
    opens.current += 1;
    setShelf({ via, count: opens.current, pocket: pocket ?? undefined, app: app ?? undefined });
    setBadge(0);
  }, []);

  useEffect(() => {
    getGeometry().then((g) => g && setGeometry(g));
    getReminder().then(setReminder);
    lockState().then((l) => setLocked(l.all));
    return subscribeAll([
      onConfirm(show),
      onGeometry(setGeometry),
      onShelfOpen((p) => openShelf(p.via, p.pocket, p.app)),
      onShelfClose(() => setShelf(null)),
      onFullscreen(setHidden),
      onReminder(setReminder),
      onLock((l) => setLocked(l.all)),
    ]);
  }, [show, openShelf]);

  const showBadge = settings?.notch.showBadge ?? false;
  const lastSeen = settings?.state.lastSeenAt ?? 0;
  useEffect(() => {
    if (!showBadge || !settings?.history.enabled) {
      setBadge(0);
      return;
    }
    const count = () =>
      getItems({ filter: "all", limit: 100, offset: 0 }).then((list) => setBadge(list.filter((i) => i.createdAt > lastSeen).length));
    void count();
    return subscribeAll([onItemsChanged(() => void count())]);
  }, [showBadge, lastSeen, settings?.history.enabled]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (!settings || hidden) return null;

  const pro = license?.valid ?? false;
  return (
    <>
      <NotchShape
        geometry={geometry}
        settings={settings}
        pro={pro}
        dark={dark}
        shown={shown}
        shelf={shelf}
        locked={locked}
        reminder={reminder}
        badge={shelf ? 0 : badge}
      />
      {import.meta.env.DEV && !isTauri && (
        <PreviewControls
          geometry={geometry}
          setGeometry={setGeometry}
          onConfirm={(p) => bus.emit("clip:confirm", p)}
          shelfOpen={shelf !== null}
          onToggleShelf={() => (shelf ? void shelfClose() : openShelf("click"))}
        />
      )}
    </>
  );
}
