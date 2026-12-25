import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { flushSync } from "react-dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import * as api from "../../lib/api";
import { onCollectionsChanged, onDropHover, onItemsChanged, onQueue, subscribeAll } from "../../lib/events";
import { colorFormats, shortcutLabel } from "../../lib/format";
import { useAutoGrow, useTick } from "../../lib/hooks";
import type { Collection, Counts, ConfirmPayload, Filter, Item, OpenVia, Permissions, QueueState, Settings } from "../../lib/types";
import { accentStyle, Logo, Stitch } from "../../components/brand";
import { Close, Code, FileLine, Folder, Gear, InOrder, Inbox, LinkLine, Picture, Pause, Pencil, Play, Search, TaskCheck } from "../../components/icons";
import Card, { CARD_W, GRID_W } from "./Card";
import ContextMenu, { canOpen, type MenuAction } from "./ContextMenu";
import NotesView from "./NotesView";
import PastePermission from "./PastePermission";
import LatestFiles from "./LatestFiles";
import Preview from "./Preview";
import RepliesView from "./RepliesView";

const TABS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "notes", label: "Notes" },
  { id: "replies", label: "Replies" },
  { id: "pinned", label: "Pinned" },
];
const TYPES: { id: "link" | "image" | "file" | "code"; label: string; Icon: typeof LinkLine }[] = [
  { id: "link", label: "Links", Icon: LinkLine },
  { id: "image", label: "Images", Icon: Picture },
  { id: "file", label: "Files", Icon: FileLine },
  { id: "code", label: "Code", Icon: Code },
];
const GAP = 8;
const DIVIDER = 10;
const QUICK_MAX_H = 92;
const RING = 5;
const DEAL_STEP = 0.035;
const FADE = 24;

interface Props {
  settings: Settings;
  pro: boolean;
  /** Height of the black strip beside the notch; 0 on screens without one. */
  strip: number;
  via: OpenVia;
  openCount: number;
  toast: ConfirmPayload | null;
}

const UNDO_MS = 6000;
/** The full explanation is shown once per run; after that a short notice is enough. */
let askedToPaste = false;

interface Notice {
  text: string;
  action?: { label: string; run: () => void };
}

export default function Shelf({ settings: s, pro, strip, via, openCount, toast }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [source, setSource] = useState<string | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [folderOpen, setFolderOpen] = useState(false);
  const folderRef = useRef<HTMLDivElement>(null);
  const [latestOpen, setLatestOpen] = useState(false);
  const latestRef = useRef<HTMLDivElement>(null);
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

  const [picks, setPicks] = useState<string[]>([]);
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [askPaste, setAskPaste] = useState<{ item: Item | null } | null>(null);
  const deleted = useRef<{ ids: string[]; at: number }>({ ids: [], at: 0 });
  const [dropping, setDropping] = useState(false);
  const [writing, setWriting] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [padFocus, setPadFocus] = useState(0);
  const [quickTask, setQuickTask] = useState(false);
  const [capFocus, setCapFocus] = useState(false);
  const [opening, setOpening] = useState(true);
  const animated = !useReducedMotion() && s.notch.animation !== "minimal";

  const root = useRef<HTMLDivElement>(null);
  const captureRef = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const noticeTimer = useRef<number | undefined>(undefined);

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
  useEffect(() => {
    if (!loaded) return;
    const t = window.setTimeout(() => setOpening(false), 600);
    return () => window.clearTimeout(t);
  }, [loaded]);
  // The notepad also stays available when clipboard history is off.
  const notesView = s.capture.enabled && ((filter === "notes" && !collectionId) || !s.history.enabled);
  const repliesView = !notesView && s.history.replies && filter === "replies" && !collectionId;
  const padView = notesView || repliesView;
  const endEditRequest = useCallback(() => setEditId(null), []);
  useAutoGrow(captureRef, capture, QUICK_MAX_H);
  const canSearch = s.history.search;
  // Without the permission a click copies, once the user has seen why.
  const clickPastes = s.history.clickPastes && !(askedToPaste && perms && !perms.accessibility);
  const canCollections = pro && s.history.collections;
  useTick(5000);

  const say = useCallback((text: string, action?: Notice["action"]) => {
    setNotice({ text, action });
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), action || text.length > 60 ? 6000 : 2500);
  }, []);

  const load = useCallback(async () => {
    if (!s.history.enabled && !s.capture.enabled) {
      setItems([]);
      setLoaded(true);
      return;
    }
    const q = canSearch && query.trim() ? query.trim() : undefined;
    // The tabs are hidden while searching, so look everywhere. Notes and Replies search themselves.
    const everywhere = q !== undefined && filter !== "notes" && filter !== "replies";
    const list = await api.getItems({
      filter: !s.history.enabled ? "notes" : everywhere ? "all" : filter,
      query: q,
      collectionId: canCollections && !everywhere ? collectionId ?? undefined : undefined,
      source: everywhere ? undefined : source ?? undefined,
      limit: 1000,
      offset: 0,
    });
    api.getCounts().then(setCounts);
    setItems(list);
    setLoaded(true);
  }, [filter, query, collectionId, source, canSearch, canCollections, s.history.enabled, s.capture.enabled]);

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

  useEffect(() => {
    if (!folderOpen && !latestOpen) return;
    const away = (e: MouseEvent) => {
      if (!folderRef.current?.contains(e.target as Node)) setFolderOpen(false);
      if (!latestRef.current?.contains(e.target as Node)) setLatestOpen(false);
    };
    window.addEventListener("mousedown", away, true);
    return () => window.removeEventListener("mousedown", away, true);
  }, [folderOpen, latestOpen]);

  useEffect(() => {
    api.queueGet().then(setQueue);
    return subscribeAll([onQueue(setQueue), onDropHover(setDropping)]);
  }, []);

  // Each time the shelf opens: reset selection, check permissions, focus what the user came for.
  useEffect(() => {
    setSelected(0);
    setMenu(null);
    setPreview(null);
    setLatestOpen(false);
    if (via === "permission") setAskPaste({ item: null });
    if (via === "capture" && s.capture.enabled) {
      setFilter("notes");
      setCollectionId(null);
    }
    api.checkPermissions().then(setPerms);
    void api.markSeen();
    requestAnimationFrame(() => {
      if (!(via === "capture" && s.capture.enabled)) root.current?.focus();
    });
    scrollRef.current?.scrollTo({ left: 0 });
  }, [openCount, via, s.capture.enabled]);

  // Whatever had focus can disappear with its tab; keys must keep working.
  useEffect(() => {
    if (document.activeElement === document.body) root.current?.focus();
  }, [filter, collectionId, source, items, picks, searchOpen]);

  useEffect(() => {
    void api.shelfSetInteractive(menu !== null || folderOpen || latestOpen || askPaste !== null || capture.trim() !== "" || writing || (searchOpen && query !== ""));
  }, [menu, folderOpen, latestOpen, askPaste, capture, writing, searchOpen, query]);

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
        say("Copied. Press ⌘V to paste it.", { label: "Paste for me", run: () => setAskPaste({ item: null }) });
      } else if (msg === "pin_limit") {
        say("Free plan keeps 3 pins.", { label: "Unlock Pro", run: () => void api.openSettings("pro") });
      } else if (msg === "reply_limit") {
        say("Free plan keeps 3 replies.", { label: "Unlock Pro", run: () => void api.openSettings("pro") });
      } else if (msg === "reminder_limit") {
        say("Saved, but free keeps 3 reminders.", { label: "Unlock Pro", run: () => void api.openSettings("pro") });
      } else if (msg === "pro_required") {
        say("That's a Pro feature.", { label: "Unlock Pro", run: () => void api.openSettings("pro") });
      } else {
        say(msg);
      }
    },
    [say],
  );

  const undoDelete = useCallback(async () => {
    const ids = deleted.current.ids.reverse();
    deleted.current = { ids: [], at: 0 };
    setNotice(null);
    try {
      for (const id of ids) await api.restoreItem(id);
    } catch (e) {
      handleError(e);
    }
  }, [handleError]);

  const remove = useCallback(
    async (item: Item) => {
      await api.deleteItem(item.id);
      const recent = Date.now() - deleted.current.at < UNDO_MS ? deleted.current.ids : [];
      deleted.current = { ids: [...recent, item.id], at: Date.now() };
      const n = deleted.current.ids.length;
      say(n === 1 ? "Card deleted." : `${n} cards deleted.`, { label: "Undo", run: () => void undoDelete() });
    },
    [say, undoDelete],
  );

  const togglePick = useCallback(
    (item: Item) => {
      if (item.sensitive || item.kind === "image" || item.kind === "file") return say("Only text, links, code, colours and notes can be combined.");
      setPicks((p) => (p.includes(item.id) ? p.filter((id) => id !== item.id) : [...p, item.id]));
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
        else if (a === "pick") togglePick(item);
        else if (a === "toReply") {
          const full = await api.getItemFull(item.id);
          await api.saveReply({ name: "", text: full?.text ?? item.snippet });
          say("Saved to Replies.");
        } else if (a === "imageText") {
          if (pro) say("Reading the image…");
          await api.copyImageText(item.id);
          setNotice(null);
        } else if (a === "toNote" || a === "toTask") {
          const full = await api.getItemFull(item.id);
          await api.saveNote({ task: a === "toTask", text: full?.text ?? item.snippet, tags: [], pinned: false });
        } else if (a === "edit") {
          setFilter("notes");
          setCollectionId(null);
          setEditId(item.id);
        }
        else if (a === "copyRgb" || a === "copyHsl") {
          const f = colorFormats(item.meta.hex ?? item.preview);
          if (f) await api.copyText(a === "copyRgb" ? f.rgb : f.hsl);
        }
        else if (a === "open") await (item.kind === "link" ? api.openLink(item.id) : api.openItem(item.id));
        else if (a === "reveal") await api.revealItem(item.id);
        else if (a === "copyPath") {
          await api.copyFilePath(item.id);
          say("File path copied");
        } else if (a === "delete") await remove(item);
        else if ("fix" in a) await api.fixText(item.id, a.fix);
        else await api.setCollection(item.id, a.collection);
      } catch (e) {
        if (api.errorText(e) === "no_accessibility" && !askedToPaste) {
          askedToPaste = true;
          setAskPaste({ item });
        } else handleError(e);
      }
    },
    [handleError, remove, say, togglePick, pro],
  );

  async function takeLatest(path: string, paste: boolean) {
    setLatestOpen(false);
    try {
      const item = await api.keepLatest(path);
      if (paste) return void act(item, "paste");
      setSearchOpen(false);
      setQuery("");
      goTo("all");
      say("Added to your pocket.");
    } catch (e) {
      handleError(e);
    }
  }

  async function copyPicks() {
    try {
      const full = await Promise.all(picks.map((id) => api.getItemFull(id)));
      await api.copyText(full.map((f) => f?.text ?? "").filter(Boolean).join("\n"));
      setPicks([]);
      if (s.history.closeShelfOnCopy) void api.shelfClose(true);
    } catch (e) {
      handleError(e);
    }
  }

  const nextKey = shortcutLabel(s.shortcuts.pasteNext);

  async function startQueue(ids?: string[]) {
    try {
      if (ids) await api.queueSet(ids);
      else await api.queueStart();
      setPicks([]);
      say(ids ? `Ready. Press ${nextKey} in any app to paste them one by one.` : `Copy a few things now, then press ${nextKey} to paste them one by one.`);
    } catch (e) {
      handleError(e);
    }
  }

  const activate = useCallback(
    (item: Item, e: { metaKey: boolean; altKey: boolean; shiftKey?: boolean }) => {
      if (e.shiftKey) return togglePick(item);
      if (e.metaKey !== clickPastes) void act(item, e.altKey ? "pastePlain" : "paste");
      else void act(item, e.altKey ? "copyPlain" : "copy");
    },
    [act, togglePick, clickPastes],
  );

  async function submitCapture() {
    const text = capture.trim();
    if (!text) return;
    try {
      if (quickTask && !s.capture.prefixes) await api.saveNote({ task: true, text, tags: [], pinned: false });
      else await api.capture(quickTask && !/^t /i.test(text) ? `t ${text}` : text);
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
      if (askPaste) setAskPaste(null);
      else if (menu) setMenu(null);
      else if (folderOpen) setFolderOpen(false);
      else if (latestOpen) setLatestOpen(false);
      else if (preview) setPreview(null);
      else if (picks.length) setPicks([]);
      else if (source) setSource(null);
      else if (searchOpen && query) setQuery("");
      else if (searchOpen) {
        setSearchOpen(false);
        root.current?.focus();
      } else void api.shelfClose(true);
      return;
    }
    if (askPaste) return;
    if (e.metaKey && (e.code === "BracketLeft" || e.code === "BracketRight") && tabs.length > 1) {
      e.preventDefault();
      const i = Math.max(0, tabs.findIndex((t) => t.id === activeTab));
      setSearchOpen(false);
      setQuery("");
      goTo(tabs[(i + (e.code === "BracketRight" ? 1 : tabs.length - 1)) % tabs.length].id);
      if (typing) root.current?.focus();
      return;
    }
    if (e.metaKey && e.key.toLowerCase() === "n" && s.capture.enabled) {
      e.preventDefault();
      openNotepad();
      return;
    }
    if (padView && !e.metaKey) return;
    if (e.key === "Tab") {
      e.preventDefault();
      if (document.activeElement === captureRef.current) root.current?.focus();
      else if (s.capture.enabled && s.capture.inShelf) captureRef.current?.focus();
      return;
    }
    if (e.metaKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      if (!canSearch) say("Turn on search in Settings → Clipboard.");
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
    if (e.metaKey && e.key.toLowerCase() === "o") {
      const target = preview ?? (padView ? null : items[selected]);
      if (target && canOpen(target)) {
        e.preventDefault();
        void act(target, "open");
      }
      return;
    }
    if (e.metaKey && e.key === ",") {
      e.preventDefault();
      void api.openSettings();
      return;
    }
    if (typing || padView) return;
    if (e.metaKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (deleted.current.ids.length && Date.now() - deleted.current.at < 15_000) void undoDelete();
      return;
    }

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
        if (picks.length && !e.shiftKey) void copyPicks();
        else if (item) activate(item, e);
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
        if (!e.metaKey) break;
        if (item) {
          e.preventDefault();
          void act(item, "pin");
        }
        return;
    }
    // Just start typing to search.
    if (canSearch && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      flushSync(() => {
        setSearchOpen(true);
        setQuery(e.key);
        setSelected(0);
      });
      searchRef.current?.focus();
      searchRef.current?.setSelectionRange(1, 1);
    }
  }

  function goTo(f: Filter, collection: string | null = null, app: string | null = null) {
    setFilter(f);
    setCollectionId(collection);
    setSource(app);
    setFolderOpen(false);
    setSelected(0);
  }

  function openNotepad() {
    setSearchOpen(false);
    setQuery("");
    goTo("notes");
    setPadFocus((n) => n + 1);
  }

  function openMenu(item: Item, e: ReactMouseEvent) {
    const r = root.current!.getBoundingClientRect();
    setMenu({ item, x: e.clientX - r.left, y: e.clientY - r.top });
  }

  const collection = canCollections ? collections.find((c) => c.id === collectionId) : undefined;
  const tabs = TABS.filter((t) => {
    if (!s.history.enabled) return t.id === "notes";
    if (t.id === "replies") return s.history.replies;
    if (t.id === "pinned") return s.history.pinsEnabled && (!!counts?.pinned || filter === "pinned");
    return true;
  });
  const activeTab = !s.history.enabled ? "notes" : collection ? null : filter;
  const showCapture = s.capture.enabled && s.capture.inShelf;
  const needAx = s.history.numberPaste && perms && !perms.accessibility;

  let empty: React.ReactNode = null;
  if (!s.history.enabled && !notesView) {
    empty = (
      <EmptyState text="Clipboard history is off.">
        <button className="btn mt-1" onClick={() => void api.openSettings("clipboard")}>
          Turn it on in Settings
        </button>
      </EmptyState>
    );
  } else if (perms?.clipboard === "denied") {
    empty = (
      <EmptyState text="Notchboard isn't allowed to read the clipboard.">
        <button className="btn mt-1" onClick={() => void api.openSystemSettings("clipboard")}>
          Allow clipboard access
        </button>
      </EmptyState>
    );
  } else if (loaded && items.length === 0) {
    empty = s.state.paused ? (
      <EmptyState text="Recording paused.">
        <button className="btn mt-1" onClick={() => void api.setPaused(false)}>
          Resume
        </button>
      </EmptyState>
    ) : (
      <EmptyState text={query ? `Nothing matches “${query}”.` : filter === "all" ? "Your pocket is empty. Copy something to fill it." : "Nothing here yet."} />
    );
  }

  const isTask = quickTask || (s.capture.prefixes && /^t /i.test(capture));
  const queueOn = !!queue && (queue.collecting || queue.left > 0);
  const controls = (
    <div className="flex shrink-0 items-center gap-0.5">
      {canSearch && (
        <IconButton
          title="Search ⌘F"
          onClick={() => {
            setSearchOpen((o) => !o);
            setQuery("");
            requestAnimationFrame(() => searchRef.current?.focus());
          }}
        >
          <Search className="size-3.5" />
        </IconButton>
      )}
      {s.history.latestFiles && s.history.enabled && (
        <div ref={latestRef} className="relative">
          <IconButton title="Last screenshot and download" on={latestOpen} onClick={() => setLatestOpen(!latestOpen)}>
            <Inbox className="size-3.5" />
          </IconButton>
          {latestOpen && <LatestFiles onUse={(path, paste) => void takeLatest(path, paste)} />}
        </div>
      )}
      {s.history.queue && s.history.enabled && (
        <IconButton title={queueOn ? "Stop pasting in order" : "Paste in order"} hint={queueOn ? undefined : `Copy several things, then press ${nextKey} to paste them one by one`} on={queueOn} dim={!pro} onClick={() => void (queueOn ? api.queueClear() : startQueue())}>
          <InOrder className="size-3.5" />
        </IconButton>
      )}
      <IconButton title={s.state.paused ? "Resume" : "Pause"} hint={s.state.paused ? "Start saving copies again" : "Copies are not saved until you resume"} on={s.state.paused} onClick={() => void api.setPaused(!s.state.paused)}>
        {s.state.paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
      </IconButton>
      <IconButton title="Settings ⌘," onClick={() => void api.openSettings()}>
        <Gear className="size-3.5" />
      </IconButton>
    </div>
  );
  const unlock = !pro && (
    <button className="btn btn-sm btn-tint" onClick={() => void api.openSettings("pro")}>
      Unlock Pro
    </button>
  );
  // In the notepad the saved note visibly lands in the list, so only problems need a message.
  const message = notice ?? (toast && (!notesView || toast.kind === "warning") ? { text: toast.preview ? `${toast.label}: ${toast.preview}` : toast.label } : null);

  return (
    <div ref={root} tabIndex={-1} className="relative flex h-full flex-col gap-2 px-4 pt-2 pb-3 outline-none" style={accentStyle(s.notch.accentColor)} onKeyDown={onKeyDown}>
      {strip > 0 && (
        <div className="on-dark absolute inset-x-0 flex items-center justify-between pr-3 pl-4 text-ink" style={{ top: -strip, height: strip, ...accentStyle(s.notch.accentColor) }}>
          <span className="flex items-center gap-1.5 text-[12px] font-semibold tracking-tight">
            <Logo className="size-[18px]" />
            Notchboard
            <span className="ml-1.5">{unlock}</span>
          </span>
          {controls}
        </div>
      )}

      {(s.history.enabled || notesView || strip === 0) && (
        <div className="flex h-6 shrink-0 items-center gap-3 text-[12px]">
          {searchOpen ? (
            <div className="flex h-6 flex-1 items-center gap-2">
              <Search className="size-3.5 text-[var(--accent)]" />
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
                placeholder="Search, or try “images today” or “safari links”"
                className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink/60"
              />
            </div>
          ) : (
            <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-4 overflow-x-auto">
              {tabs.map((t) => (
                <FilterTab
                  key={t.id}
                  active={t.id === activeTab}
                  count={t.id === "notes" ? counts?.todo || undefined : t.id === activeTab ? items.length : undefined}
                  title={t.id === "notes" && counts?.todo ? `${counts.todo} to do` : undefined}
                  onClick={() => goTo(t.id)}
                >
                  {t.label}
                </FilterTab>
              ))}
            </div>
          )}
          {source && (
            <button className="btn btn-sm btn-tint shrink-0" title="Show all apps" onClick={() => goTo(filter, collectionId, null)}>
              {source}
              <Close className="size-2" />
            </button>
          )}
          {!searchOpen && s.history.enabled && (
            <div className="flex shrink-0 items-center gap-0.5">
              {TYPES.filter((t) => counts?.[t.id] || filter === t.id).map(({ id, label, Icon }) => (
                <TypeButton key={id} label={label} count={filter === id ? items.length : counts?.[id] ?? 0} on={filter === id} onClick={() => goTo(filter === id ? "all" : id, null, source)}>
                  <Icon className="size-3.5" />
                </TypeButton>
              ))}
              {canCollections && collections.length > 0 && (
                <div ref={folderRef} className="relative">
                  <TypeButton
                    label={collection ? `${collection.emoji ?? ""} ${collection.name}`.trim() : "Collections"}
                    count={collection ? items.length : collections.length}
                    on={!!collection}
                    onClick={() => (collection ? goTo("all") : setFolderOpen(!folderOpen))}
                  >
                    <Folder className="size-3.5" />
                  </TypeButton>
                  {folderOpen && (
                    <div role="menu" className="notes-scroll absolute top-full right-0 z-40 mt-1 max-h-[170px] w-max max-w-[220px] min-w-[140px] overflow-y-auto rounded-lg border border-ink/10 bg-(--popover) p-1 text-ink shadow-2xl">
                      {collections.map((c) => (
                        <button key={c.id} role="menuitem" className="block w-full truncate rounded-[5px] px-2 py-1 text-left hover:bg-[var(--accent)] hover:text-[var(--on-accent)]" onClick={() => goTo("all", c.id)}>
                          {`${c.emoji ?? ""} ${c.name}`.trim()}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {strip === 0 && unlock}
          {strip === 0 && controls}
        </div>
      )}

      <div ref={area} className={`relative min-h-0 flex-1 ${padView ? "flex" : "-mx-1"}`}>
        {notesView ? (
          <NotesView
            items={items}
            shortcuts={s.capture.prefixes}
            pinsEnabled={s.history.pinsEnabled}
            reminders={s.capture.reminders}
            animated={animated}
            searching={searchOpen}
            focusKey={openCount + padFocus}
            editId={editId}
            onEditStarted={endEditRequest}
            onBusy={setWriting}
            onError={handleError}
            say={say}
          />
        ) : repliesView ? (
          <RepliesView items={items} searching={searchOpen} onPaste={(i) => void act(i, "paste")} onBusy={setWriting} onError={handleError} say={say} />
        ) : empty ?? (
          <div
            ref={scrollRef}
            role="listbox"
            className="no-scrollbar h-full overflow-x-auto overflow-y-hidden"
            style={{ maskImage: `linear-gradient(to right, #000 calc(100% - ${FADE}px), transparent)` }}
            onWheel={(e) => {
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) scrollRef.current!.scrollLeft += e.deltaY;
            }}
          >
            <div className="relative h-full" style={{ width: virt.getTotalSize() }}>
              {virt.getVirtualItems().map((col) => (
                <div
                  key={col.key}
                  className="absolute flex flex-col"
                  style={{ top: RING, left: col.start + (col.index === dividerCol ? DIVIDER : 0), gap: GAP, height: rows * cardH + (rows - 1) * GAP }}
                >
                  {col.index === dividerCol && <span className="absolute top-2 bottom-2 w-px bg-ink/15" style={{ left: -DIVIDER / 2 - 1 }} />}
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
                        animated={animated}
                        dealDelay={animated && opening ? idx * DEAL_STEP : null}
                        picked={picks.includes(item.id) ? picks.indexOf(item.id) + 1 : undefined}
                        onSelect={() => setSelected(idx)}
                        onActivate={(e) => activate(item, e)}
                        onMenu={(e) => openMenu(item, e)}
                        onToggleTask={() => void api.toggleTask(item.id)}
                        pinsEnabled={s.history.pinsEnabled}
                        imageText={s.history.imageText}
                        clickPastes={clickPastes}
                        onQuick={(a) => void act(item, a)}
                        onSource={source ? undefined : () => goTo(filter, collectionId, item.sourceName ?? null)}
                        onError={handleError}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
        <AnimatePresence>
          {message && (
            <motion.div
              className={`absolute bottom-2.5 z-30 flex ${padView ? "left-[73%] max-w-[52%]" : "left-1/2 max-w-[92%]"} items-center gap-3 rounded-lg bg-(--popover) px-3 py-1.5 text-[12px] whitespace-nowrap text-ink shadow-[0_4px_16px_rgba(0,0,0,0.35)]`}
              initial={{ opacity: 0, y: 14, x: "-50%" }}
              animate={{ opacity: 1, y: 0, x: "-50%" }}
              exit={{ opacity: 0, y: 8, x: "-50%" }}
              transition={{ duration: 0.16 }}
            >
              <span className="truncate">{message.text}</span>
              {notice?.action && (
                <button
                  className="btn btn-sm btn-primary -mr-1.5"
                  onClick={() => {
                    notice.action?.run();
                    setNotice(null);
                  }}
                >
                  {notice.action.label}
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className={`min-h-7 shrink-0 items-end gap-4 ${padView ? "hidden" : "flex"}`}>
        {showCapture && (
          <div className="relative flex min-w-0 flex-1">
            <button
              title={isTask ? "Saving as a task. Click for a note" : "Saving as a note. Click for a task"}
              aria-label={isTask ? "Switch to note" : "Switch to task"}
              className="absolute top-0.5 left-1 z-10 rounded-md p-[5px] text-[var(--accent)] hover:bg-ink/10"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQuickTask(!isTask);
                if (isTask) setCapture((c) => c.replace(/^t /i, ""));
                captureRef.current?.focus();
              }}
            >
              <motion.span key={isTask ? "task" : "note"} className="block" initial={{ scale: 0.4 }} animate={{ scale: 1 }}>
                {isTask ? <TaskCheck className="size-3.5" /> : <Pencil className="size-3.5" />}
              </motion.span>
            </button>
            <textarea
              ref={captureRef}
              rows={1}
              value={capture}
              onChange={(e) => setCapture(e.target.value)}
              onFocus={() => setCapFocus(true)}
              onBlur={() => setCapFocus(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submitCapture();
                }
              }}
              placeholder={`${isTask ? "Add a task" : "Write a quick note"}${capFocus ? " (⇧↩\u{FE0E} for a new line)" : ""}`}
              className="notes-scroll min-h-7 w-full motion-safe:transition-[height] motion-safe:duration-150 shrink-0 resize-none rounded-lg bg-ink/[0.07] py-1.5 pr-26 pl-8 text-[12px] leading-4 text-ink outline-none placeholder:text-ink/60 focus:bg-ink/[0.1]"
            />
            {capture.trim() && (
              <button className="btn btn-sm btn-primary absolute right-0.5 bottom-0.5" onMouseDown={(e) => e.preventDefault()} onClick={() => void submitCapture()}>
                {isTask ? "Save task" : "Save note"}
                <span className="font-normal opacity-80">{"↩\u{FE0E}"}</span>
              </button>
            )}
          </div>
        )}
        {!capFocus && !empty && (
          <span className="ml-auto flex h-7 shrink-0 items-center gap-3">
            {picks.length > 0 ? (
              <motion.span className="flex items-center gap-1.5" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.16 }}>
                <button className="btn btn-quiet" onClick={() => setPicks([])}>
                  Clear
                </button>
                {picks.length === 1 && <span className="text-[12px] text-ink/75">⇧ click more cards to combine them</span>}
                {s.history.queue && picks.length > 1 && (
                  <button className="btn" onClick={() => void startQueue(picks)}>
                    Paste in order
                  </button>
                )}
                {picks.length > 1 && (
                  <button className="btn btn-primary" onClick={() => void copyPicks()}>
                    {`Copy ${picks.length} cards as one`}
                  </button>
                )}
              </motion.span>
            ) : queueOn ? (
              <span className="flex items-center gap-2 text-[12px] text-ink">
                {queue.left === 0 ? (
                  "Copy things to add them"
                ) : (
                  <span>
                    <b className="font-semibold">{queue.left} to paste.</b> Press {nextKey}
                  </span>
                )}
                <button className="btn btn-sm" onClick={() => void api.queueClear()}>
                  Stop
                </button>
              </span>
            ) : needAx ? (
              <button className="btn btn-sm text-alert" onClick={() => setAskPaste({ item: null })}>
                Allow Accessibility for ⌘1–9
              </button>
            ) : (
              <>
                {canSearch && <Hint keys="Type" label="to search" />}
                {clickPastes ? <Hint keys="⌘ click" label="Copy" /> : <Hint keys={"⌘↩\u{FE0E}"} label="Paste" />}
                <Hint keys="⇧ click" label="Combine" />
              </>
            )}
          </span>
        )}
      </div>

      <AnimatePresence>
        {dropping && (
          <motion.div
            className="absolute inset-2 z-40 flex items-center justify-center gap-3 rounded-[18px] bg-(--popover) text-[15px] font-semibold text-ink outline-2 -outline-offset-8 outline-[var(--accent)] outline-dashed"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            <motion.span className="text-[var(--accent)]" animate={animated ? { y: [0, 5, 0] } : undefined} transition={{ repeat: Infinity, duration: 1 }}>
              <Logo className="size-10" />
            </motion.span>
            Drop it in your pocket
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {askPaste && (
          <PastePermission
            item={askPaste.item}
            onPaste={(i) => {
              setAskPaste(null);
              void act(i, "paste");
            }}
            onClose={() => {
              setAskPaste(null);
              root.current?.focus();
            }}
          />
        )}
      </AnimatePresence>
      {preview && <Preview item={preview} onOpen={() => void act(preview, "open")} onClose={() => setPreview(null)} />}
      {menu && (
        <ContextMenu
          item={menu.item}
          x={menu.x}
          y={menu.y}
          pro={pro}
          pinsEnabled={s.history.pinsEnabled}
          collections={s.history.collections || !pro ? collections : null}
          notes={s.capture.enabled}
          replies={s.history.replies}
          fixes={s.history.textFixes}
          imageText={s.history.imageText}
          clickPastes={clickPastes}
          onAction={(a) => void act(menu.item, a)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/** Shows at once on hover; the system tooltip takes seconds. */
function Tip({ title, hint }: { title: string; hint?: string }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute top-full right-0 z-50 mt-1 hidden w-max max-w-[210px] rounded-md bg-(--popover) px-2 py-1 text-left text-[11px] leading-[15px] font-normal whitespace-normal text-ink shadow-[0_3px_12px_rgba(0,0,0,0.35)] group-hover/tip:block"
    >
      <b className="font-semibold">{title}</b>
      {hint && <span className="block text-ink/75">{hint}</span>}
    </span>
  );
}

function IconButton({ title, hint, on, dim, onClick, children }: { title: string; hint?: string; on?: boolean; dim?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      aria-label={hint ? `${title}: ${hint}` : title}
      className={`group/tip relative rounded-md p-1.5 transition-colors hover:bg-ink/10 hover:text-ink ${on ? "text-[var(--accent)]" : dim ? "text-ink/35" : "text-ink/70"}`}
      onClick={onClick}
    >
      {children}
      <Tip title={title} hint={hint} />
    </button>
  );
}

function TypeButton({ label, count, on, onClick, children }: { label: string; count: number; on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      aria-label={label}
      aria-pressed={on}
      className={`group/tip relative flex h-6 items-center gap-1.5 rounded-md px-1.5 whitespace-nowrap transition-colors ${on ? "bg-[var(--accent)]/15 font-semibold text-[var(--accent)]" : "text-ink/65 hover:bg-ink/10 hover:text-ink"}`}
      onClick={onClick}
    >
      {children}
      {on && (
        <>
          <span className="max-w-[110px] truncate">{label}</span>
          <span className="font-normal tabular-nums opacity-80">{count}</span>
          <Close className="size-2" />
        </>
      )}
      <Tip title={on ? "Show everything" : `${label} · ${count}`} />
    </button>
  );
}

function FilterTab({ active, count, title, onClick, children }: { active: boolean; count?: number; title?: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button title={title} onClick={onClick} className={`relative h-6 shrink-0 whitespace-nowrap transition-colors ${active ? "font-semibold text-ink" : "text-ink/65 hover:text-ink"}`}>
      {children}
      {count !== undefined && <span className="ml-1 font-normal text-ink/60 tabular-nums">{count}</span>}
      {active && (
        <motion.span layoutId="filter" className="absolute inset-x-0 bottom-0 text-[var(--accent)]" transition={{ type: "spring", stiffness: 500, damping: 36 }}>
          <Stitch />
        </motion.span>
      )}
    </button>
  );
}

function Hint({ keys, label }: { keys: string; label: string }) {
  return (
    <span className="flex items-center gap-1 text-[11px] leading-4 text-ink/65">
      <span className="font-semibold text-ink/85">{keys}</span>
      {label}
    </span>
  );
}

function EmptyState({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center gap-4 text-[13px] text-ink/75">
      <motion.span className="text-[var(--accent)]" initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 16 }}>
        <Logo outline className="size-16" />
      </motion.span>
      <span className="flex flex-col items-start gap-1">
        <span>{text}</span>
        {children}
      </span>
    </div>
  );
}
