import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import * as api from "../../lib/api";
import { onCollectionsChanged, onItemsChanged, subscribeAll } from "../../lib/events";
import { useTick } from "../../lib/hooks";
import type { Collection, ConfirmPayload, Filter, Item, OpenVia, Permissions, Settings } from "../../lib/types";
import { Gear, Pause, Pencil, Play, Search } from "../../components/icons";
import Card, { CARD_W, GRID_W } from "./Card";
import ContextMenu, { type MenuAction } from "./ContextMenu";
import Preview from "./Preview";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "text", label: "Text" },
  { id: "link", label: "Links" },
  { id: "image", label: "Images" },
  { id: "file", label: "Files" },
  { id: "code", label: "Code" },
  { id: "notes", label: "Notes" },
  { id: "pinned", label: "Pinned" },
];
const GAP = 8;
const DIVIDER = 10;
const RING = 3;
const FADE = 24;

interface Props {
  settings: Settings;
  pro: boolean;
  via: OpenVia;
  openCount: number;
  toast: ConfirmPayload | null;
}

interface Notice {
  text: string;
  action?: { label: string; run: () => void };
}

export default function Shelf({ settings: s, pro, via, openCount, toast }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [capture, setCapture] = useState("");
  const [selected, setSelected] = useState(0);
  const [menu, setMenu] = useState<{ item: Item; x: number; y: number } | null>(null);
  const [preview, setPreview] = useState<Item | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [cmdHeld, setCmdHeld] = useState(false);
  const [perms, setPerms] = useState<Permissions | null>(null);
  const [areaH, setAreaH] = useState(150);

  const root = useRef<HTMLDivElement>(null);
  const captureRef = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const noticeTimer = useRef<number | undefined>(undefined);

  const accent = s.notch.accentColor;
  const grid = s.notch.layout === "grid";
  const rows = grid ? 2 : 1;
  const cardW = grid ? GRID_W : CARD_W;
  const cardH = Math.max(56, Math.floor((areaH - RING * 2 - (rows - 1) * GAP) / rows));
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAreaH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const canSearch = pro && s.history.search;
  const canCollections = pro && s.history.collections;
  useTick(5000);

  const say = useCallback((text: string, action?: Notice["action"]) => {
    setNotice({ text, action });
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), action ? 6000 : 2500);
  }, []);

  const load = useCallback(async () => {
    if (!s.history.enabled) {
      setItems([]);
      setLoaded(true);
      return;
    }
    const list = await api.getItems({
      filter,
      query: canSearch && query.trim() ? query.trim() : undefined,
      collectionId: canCollections ? collectionId ?? undefined : undefined,
      limit: 1000,
      offset: 0,
    });
    setItems(list);
    setLoaded(true);
  }, [filter, query, collectionId, canSearch, canCollections, s.history.enabled]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (canCollections) api.getCollections().then(setCollections);
    return subscribeAll([
      onItemsChanged(() => void load()),
      onCollectionsChanged(() => canCollections && api.getCollections().then(setCollections)),
    ]);
  }, [load, canCollections]);

  // Each time the shelf opens: reset selection, check permissions, focus what the user came for.
  useEffect(() => {
    setSelected(0);
    setMenu(null);
    setPreview(null);
    api.checkPermissions().then(setPerms);
    void api.markSeen();
    requestAnimationFrame(() => {
      if (via === "capture" && s.capture.enabled) captureRef.current?.focus();
      else root.current?.focus();
    });
    scrollRef.current?.scrollTo({ left: 0 });
  }, [openCount, via, s.capture.enabled]);

  useEffect(() => {
    void api.shelfSetInteractive(menu !== null || capture.trim() !== "" || (searchOpen && query !== ""));
  }, [menu, capture, searchOpen, query]);

  useEffect(() => {
    const up = (e: KeyboardEvent) => !e.metaKey && setCmdHeld(false);
    const blur = () => setCmdHeld(false);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  useEffect(() => {
    if (selected >= items.length) setSelected(Math.max(0, items.length - 1));
  }, [items.length, selected]);

  const dividerAt = useMemo(() => {
    const i = items.findIndex((it) => !it.pinned);
    return i > 0 ? i : -1;
  }, [items]);

  // Columns: one card per column in row layout, two in grid layout.
  const columns = Math.ceil(items.length / rows);
  const dividerCol = dividerAt > 0 ? Math.floor(dividerAt / rows) : -1;
  const virt = useVirtualizer({
    horizontal: true,
    count: columns,
    getScrollElement: () => scrollRef.current,
    estimateSize: (c) => cardW + GAP + (c === dividerCol ? DIVIDER : 0),
    paddingStart: RING,
    paddingEnd: FADE,
    scrollPaddingStart: RING,
    scrollPaddingEnd: FADE,
    overscan: 4,
  });

  useEffect(() => {
    virt.measure();
  }, [cardW, dividerCol, virt]);

  useEffect(() => {
    if (items.length) virt.scrollToIndex(Math.floor(selected / rows), { align: "auto" });
  }, [selected, rows, items.length, virt]);

  const handleError = useCallback(
    (e: unknown) => {
      const msg = api.errorText(e);
      if (msg === "no_accessibility") {
        say("Copied. Allow Accessibility to paste directly.", { label: "Allow", run: () => void api.requestAccessibility() });
      } else if (msg === "pin_limit") {
        say("Free plan keeps 3 pins.", { label: "Unlock Pro", run: () => void api.openSettings("pro") });
      } else if (msg === "pro_required") {
        say("That's a Pro feature.", { label: "Unlock Pro", run: () => void api.openSettings("pro") });
      } else {
        say(msg);
      }
    },
    [say],
  );

  const act = useCallback(
    async (item: Item, a: MenuAction) => {
      try {
        if (a === "copy") await api.copyItem(item.id);
        else if (a === "copyPlain") await api.copyItem(item.id, true);
        else if (a === "paste") await api.pasteItem(item.id);
        else if (a === "pastePlain") await api.pasteItem(item.id, true);
        else if (a === "pin") await api.pinItem(item.id, !item.pinned);
        else if (a === "preview") setPreview(item);
        else if (a === "openLink") await api.openLink(item.id);
        else if (a === "reveal") await api.revealItem(item.id);
        else if (a === "copyPath") {
          await api.copyFilePath(item.id);
          say("File path copied");
        } else if (a === "delete") await api.deleteItem(item.id);
        else await api.setCollection(item.id, a.collection);
      } catch (e) {
        handleError(e);
      }
    },
    [handleError, say],
  );

  const activate = useCallback(
    (item: Item, e: { metaKey: boolean; altKey: boolean }) => {
      if (e.metaKey) void act(item, e.altKey ? "pastePlain" : "paste");
      else void act(item, e.altKey ? "copyPlain" : "copy");
    },
    [act],
  );

  async function submitCapture() {
    const text = capture.trim();
    if (!text) return;
    try {
      await api.capture(text);
      setCapture("");
    } catch (e) {
      handleError(e);
    }
  }

  async function movePin(item: Item, dir: -1 | 1) {
    const pins = items.filter((i) => i.pinned);
    const i = pins.findIndex((p) => p.id === item.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= pins.length) return;
    [pins[i], pins[j]] = [pins[j], pins[i]];
    await api.reorderPins(pins.map((p) => p.id));
    setSelected(items.indexOf(item) + dir);
  }

  function onKeyDown(e: ReactKeyboardEvent) {
    if (e.key === "Meta") setCmdHeld(true);
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;

    if (e.key === "Escape") {
      e.preventDefault();
      if (menu) setMenu(null);
      else if (preview) setPreview(null);
      else if (searchOpen && query) setQuery("");
      else if (searchOpen) {
        setSearchOpen(false);
        root.current?.focus();
      } else void api.shelfClose(true);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      if (document.activeElement === captureRef.current) root.current?.focus();
      else if (s.capture.enabled && s.capture.inShelf) captureRef.current?.focus();
      return;
    }
    if (e.metaKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      if (!canSearch) handleError("pro_required");
      else {
        setSearchOpen(true);
        requestAnimationFrame(() => searchRef.current?.focus());
      }
      return;
    }
    if (e.metaKey && /^[1-9]$/.test(e.key)) {
      e.preventDefault();
      const item = items[Number(e.key) - 1];
      if (!pro) handleError("pro_required");
      else if (!s.history.numberPaste) say("Turn on ⌘1–9 paste in Settings → Clipboard.");
      else if (item) void act(item, "paste");
      return;
    }
    if (e.metaKey && e.key === ",") {
      e.preventDefault();
      void api.openSettings();
      return;
    }
    if (typing) return;

    const item = items[selected];
    const step = (d: number) => {
      e.preventDefault();
      setSelected((i) => Math.min(Math.max(0, i + d), Math.max(0, items.length - 1)));
    };
    switch (e.key) {
      case "ArrowRight":
        if (e.metaKey && item?.pinned) return void movePin(item, 1);
        return step(rows);
      case "ArrowLeft":
        if (e.metaKey && item?.pinned) return void movePin(item, -1);
        return step(-rows);
      case "ArrowDown":
        return grid ? step(selected % 2 === 0 ? 1 : 0) : undefined;
      case "ArrowUp":
        return grid ? step(selected % 2 === 1 ? -1 : 0) : undefined;
      case "Enter":
        e.preventDefault();
        if (item) activate(item, e);
        return;
      case " ":
        e.preventDefault();
        setPreview((p) => (p ? null : item ?? null));
        return;
      case "Backspace":
      case "Delete":
        e.preventDefault();
        if (item) void act(item, "delete");
        return;
      case "p":
        if (e.metaKey && item) {
          e.preventDefault();
          void act(item, "pin");
        }
        return;
    }
  }

  function openMenu(item: Item, e: ReactMouseEvent) {
    const r = root.current!.getBoundingClientRect();
    setMenu({ item, x: e.clientX - r.left, y: e.clientY - r.top });
  }

  const showCapture = s.capture.enabled && s.capture.inShelf;
  const needAx = s.history.numberPaste && perms && !perms.accessibility;

  let empty: React.ReactNode = null;
  if (!s.history.enabled) {
    empty = (
      <EmptyState text="Clipboard history is off.">
        <button className="text-[var(--accent)] hover:underline" onClick={() => void api.openSettings("clipboard")}>
          Turn it on in Settings
        </button>
      </EmptyState>
    );
  } else if (perms?.clipboard === "denied") {
    empty = (
      <EmptyState text="Notchboard isn't allowed to read the clipboard.">
        <button className="text-[var(--accent)] hover:underline" onClick={() => void api.openSystemSettings("clipboard")}>
          Allow clipboard access
        </button>
      </EmptyState>
    );
  } else if (loaded && items.length === 0) {
    empty = s.state.paused ? (
      <EmptyState text="Recording paused.">
        <button className="text-[var(--accent)] hover:underline" onClick={() => void api.setPaused(false)}>
          Resume
        </button>
      </EmptyState>
    ) : (
      <EmptyState text={query ? `Nothing matches “${query}”.` : filter === "all" ? "Copy anything — it'll show up here." : "Nothing here yet."} />
    );
  }

  return (
    <div
      ref={root}
      tabIndex={-1}
      className="relative flex h-full flex-col gap-2 px-3.5 pt-2 pb-2 outline-none"
      style={{ ["--accent" as string]: accent }}
      onKeyDown={onKeyDown}
    >
      {showCapture && (
        <div className="relative flex shrink-0">
          <Pencil className="absolute top-[9px] left-3 size-3 text-white/50" />
          <textarea
            ref={captureRef}
            rows={1}
            value={capture}
            onChange={(e) => setCapture(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submitCapture();
              }
            }}
            placeholder={s.capture.prefixes ? "Type a note…  (t task, #tag, ! pin)" : "Type a note…"}
            className="h-[30px] max-h-[60px] min-h-[30px] w-full shrink-0 resize-none rounded-[10px] bg-white/[0.09] pr-16 pl-8 py-[7px] text-[12px] leading-4 text-white outline-none placeholder:text-white/50 focus:bg-white/[0.12] focus:ring-1 focus:ring-[var(--accent)]"
            style={{ fieldSizing: "content" } as React.CSSProperties}
          />
          {capture.trim() && <Hint keys={"↩\u{FE0E}"} label="Save" className="absolute top-[7px] right-3" />}
        </div>
      )}

      {s.history.enabled && (
        <div className="flex shrink-0 items-center gap-1 text-[11px]">
          {searchOpen ? (
            <div className="flex flex-1 items-center gap-1.5 rounded-full bg-white/[0.09] px-2.5 py-[3px]">
              <Search className="size-3 text-white/50" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelected(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" || e.key === "Enter") {
                    e.preventDefault();
                    root.current?.focus();
                    if (e.key === "Enter" && items[0]) activate(items[0], e);
                  }
                }}
                placeholder="Search history"
                className="min-w-0 flex-1 bg-transparent text-white outline-none placeholder:text-white/50"
              />
            </div>
          ) : (
            <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
              {FILTERS.filter((f) => f.id !== "pinned" || s.history.pinsEnabled).map((f) => (
                <Chip key={f.id} active={filter === f.id && !collectionId} onClick={() => { setFilter(f.id); setCollectionId(null); setSelected(0); }}>
                  {f.label}
                </Chip>
              ))}
              {canCollections &&
                collections.map((c) => (
                  <Chip key={c.id} active={collectionId === c.id} onClick={() => { setCollectionId(collectionId === c.id ? null : c.id); setFilter("all"); setSelected(0); }}>
                    {c.emoji ? `${c.emoji} ` : ""}
                    {c.name}
                  </Chip>
                ))}
            </div>
          )}
          <button
            title={canSearch ? "Search (⌘F)" : "Search is a Pro feature"}
            className={`rounded-md p-1 hover:bg-white/10 ${canSearch ? "text-white/60" : "text-white/25"}`}
            onClick={() => {
              if (!canSearch) return handleError("pro_required");
              setSearchOpen((o) => !o);
              setQuery("");
              requestAnimationFrame(() => searchRef.current?.focus());
            }}
          >
            <Search className="size-3.5" />
          </button>
        </div>
      )}

      <div ref={area} className="relative min-h-0 flex-1">
        {empty ?? (
          <div ref={scrollRef} role="listbox" className="no-scrollbar h-full overflow-x-auto overflow-y-hidden" style={{ maskImage: `linear-gradient(to right, #000 calc(100% - ${FADE}px), transparent)` }} onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) scrollRef.current!.scrollLeft += e.deltaY;
          }}>
            <div className="relative h-full" style={{ width: virt.getTotalSize() }}>
              {virt.getVirtualItems().map((col) => (
                <div
                  key={col.key}
                  className="absolute flex flex-col"
                  style={{ top: RING, left: col.start + (col.index === dividerCol ? DIVIDER : 0), gap: GAP, height: rows * cardH + (rows - 1) * GAP }}
                >
                  {col.index === dividerCol && <span className="absolute top-2 bottom-2 w-px bg-white/15" style={{ left: -DIVIDER / 2 - 1 }} />}
                  {Array.from({ length: rows }, (_, r) => {
                    const idx = col.index * rows + r;
                    const item = items[idx];
                    if (!item) return null;
                    return (
                      <Card
                        key={item.id}
                        item={item}
                        selected={idx === selected}
                        number={cmdHeld && pro && s.history.numberPaste && idx < 9 ? idx + 1 : undefined}
                        compact={grid}
                        width={cardW}
                        height={cardH}
                        accent={accent}
                        onSelect={() => setSelected(idx)}
                        onActivate={(e) => activate(item, e)}
                        onMenu={(e) => openMenu(item, e)}
                        onToggleTask={() => void api.toggleTask(item.id)}
                        onError={handleError}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex h-[18px] shrink-0 items-center gap-2 text-[10px] text-white/55">
        {notice ? (
          <span className="flex min-w-0 items-center gap-2 text-white/80">
            <span className="truncate">{notice.text}</span>
            {notice.action && (
              <button className="shrink-0 font-semibold text-[var(--accent)] hover:underline" onClick={notice.action.run}>
                {notice.action.label}
              </button>
            )}
          </span>
        ) : toast ? (
          <span className="truncate text-white/80">
            {toast.label}
            {toast.preview ? ` · ${toast.preview}` : ""}
          </span>
        ) : (
          <>
            <span>
              {items.length} {items.length === 1 ? "item" : "items"}
            </span>
            {!pro && s.history.enabled && (
              <button className="hover:text-white/80" onClick={() => void api.openSettings("pro")}>
                · Free keeps {s.history.maxItems} · Unlock Pro
              </button>
            )}
            {needAx && (
              <button className="text-amber-300 hover:underline" onClick={() => void api.requestAccessibility()}>
                Allow Accessibility for ⌘1–9
              </button>
            )}
          </>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {!notice && !toast && !empty && (
            <span className="mr-2 flex gap-2.5">
              <Hint keys={"↩\u{FE0E}"} label="Copy" />
              <Hint keys={"⌘↩\u{FE0E}"} label="Paste" />
              <Hint keys="Space" label="Preview" />
            </span>
          )}
          <button
            title={s.state.paused ? "Resume recording" : "Pause recording"}
            className={`rounded p-1 hover:bg-white/10 ${s.state.paused ? "text-amber-300" : ""}`}
            onClick={() => void api.setPaused(!s.state.paused)}
          >
            {s.state.paused ? <Play className="size-3" /> : <Pause className="size-3" />}
          </button>
          <button title="Settings (⌘,)" className="rounded p-1 hover:bg-white/10" onClick={() => void api.openSettings()}>
            <Gear className="size-3" />
          </button>
        </div>
      </div>

      {preview && <Preview item={preview} onClose={() => setPreview(null)} />}
      {menu && (
        <ContextMenu
          item={menu.item}
          x={menu.x}
          y={menu.y}
          pro={pro}
          pinsEnabled={s.history.pinsEnabled}
          collections={s.history.collections || !pro ? collections : null}
          onAction={(a) => void act(menu.item, a)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 rounded-full px-2.5 py-[3px] whitespace-nowrap transition-colors ${
        active ? "bg-white/[0.18] font-medium text-white" : "text-white/60 hover:bg-white/10 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function Hint({ keys, label, className = "" }: { keys: string; label: string; className?: string }) {
  return (
    <span className={`flex items-center gap-1 text-[10px] leading-4 text-white/55 ${className}`}>
      <kbd className="rounded bg-white/[0.12] px-1 font-sans text-white/75">{keys}</kbd>
      {label}
    </span>
  );
}

function EmptyState({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1 text-[12px] text-white/60">
      <span>{text}</span>
      {children}
    </div>
  );
}
