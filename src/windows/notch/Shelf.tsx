import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { flushSync } from "react-dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import * as api from "../../lib/api";
import { onCardDrop, onCardOver, onCollectionsChanged, onDropLand, onDropOver, onItemsChanged, onQueue, onShelfClose, subscribeAll } from "../../lib/events";
import { colorFormats, dayGroup, shortcutLabel } from "../../lib/format";
import { useAutoGrow, useTick } from "../../lib/hooks";
import type { Collection, Counts, ConfirmPayload, DropAt, Filter, Item, OpenVia, Permissions, QueueState, Settings } from "../../lib/types";
import { accentStyle, Logo } from "../../components/brand";
import { Bubble, Close, Code, Drop, FileLine, Folder, Gear, Grid, InOrder, Inbox, LinkLine, More, Pause, Pencil, Picture, PinLine, Play, Search, TaskCheck } from "../../components/icons";
import Card, { CARD_W, GRID_W } from "./Card";
import BlankNote from "./BlankNote";
import ContextMenu, { canEdit, canOpen, type MenuAction } from "./ContextMenu";
import EditCard from "./EditCard";
import NotesView from "./NotesView";
import PastePermission from "./PastePermission";
import LatestFiles from "./LatestFiles";
import MoreMenu, { type MoreEntry } from "./MoreMenu";
import Pockets, { type Target } from "./Pockets";
import Preview from "./Preview";
import RepliesView from "./RepliesView";

const SIDE: { id: Filter; label: string; Icon: typeof LinkLine; gap?: boolean }[] = [
  { id: "all", label: "All", Icon: Grid },
  { id: "pinned", label: "Pinned", Icon: PinLine },
  { id: "link", label: "Links", Icon: LinkLine },
  { id: "image", label: "Images", Icon: Picture },
  { id: "file", label: "Files", Icon: FileLine },
  { id: "code", label: "Code", Icon: Code },
  { id: "color", label: "Colours", Icon: Drop },
  { id: "notes", label: "Notes", Icon: Pencil, gap: true },
  { id: "replies", label: "Replies", Icon: Bubble },
];
const GAP = 8;
const DIVIDER = 10;
const LABEL = 22;
const TIP_TIMES = 3;
/** Tips about privacy wait until the basics are familiar. */
const LATER_MS = 3 * 86_400_000;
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
  /** Open on this pocket: the likely one for the app with this name. */
  pocket?: string;
  app?: string;
  openCount: number;
  /** Just unlocked: the cards come up out of the pocket. */
  rise: boolean;
  toast: ConfirmPayload | null;
}

const UNDO_MS = 6000;
/** The full explanation is shown once per run; after that a short notice is enough. */
let askedToPaste = false;
/** A quick note that was not saved yet, kept while the shelf is closed. */
let quickDraft = "";

interface Notice {
  text: string;
  action?: { label: string; run: () => void };
}

export default function Shelf({ settings: s, pro, strip, via, pocket, app, openCount, toast, rise }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter>((pocket as Filter | undefined) ?? "all");
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [source, setSource] = useState<string | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [popover, setPopover] = useState<"latest" | "more" | null>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const [keepOpen, setKeepOpen] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [tipId, setTipId] = useState<string | null>(null);
  const [lifted, setLifted] = useState<{ item: Item; x: number; y: number; over: string | null; caught?: boolean } | null>(null);
  const [spilled, setSpilled] = useState("");
  const [switched, setSwitched] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [capture, setCapture] = useState(quickDraft);
  const [selected, setSelected] = useState(0);
  const [menu, setMenu] = useState<{ item: Item; x: number; y: number } | null>(null);
  const [preview, setPreview] = useState<Item | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [cmdHeld, setCmdHeld] = useState(false);
  const [perms, setPerms] = useState<Permissions | null>(null);
  const [areaH, setAreaH] = useState(150);

  const [keysUsed, setKeysUsed] = useState(false);
  const [picks, setPicks] = useState<string[]>([]);
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [askPaste, setAskPaste] = useState<{ item: Item | null } | null>(null);
  const deleted = useRef<{ ids: string[]; at: number }>({ ids: [], at: 0 });
  const [dropping, setDropping] = useState<(DropAt & { over: string | null; caught?: boolean }) | null>(null);
  const [writing, setWriting] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [padFocus, setPadFocus] = useState(0);
  const [quickTask, setQuickTask] = useState(false);
  const [capFocus, setCapFocus] = useState(false);
  const [opening, setOpening] = useState(true);
  const animated = !useReducedMotion() && s.notch.animation !== "minimal";

  const root = useRef<HTMLDivElement>(null);
  const captureRef = useRef<HTMLTextAreaElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const noteFrom = useRef<{ x: number; y: number } | null>(null);
  const loads = useRef(0);
  /** The search the cards on screen belong to. */
  const shownFor = useRef("");
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const spilledRef = useRef("all|");
  const noticeTimer = useRef<number | undefined>(undefined);

  const grid = s.notch.layout === "grid";
  const rows = grid ? 2 : 1;
  const cardW = grid ? (s.notch.pockets ? 130 : GRID_W) : CARD_W;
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
  }, [loaded, spilled]);
  // The notepad also stays available when clipboard history is off.
  const notesView = s.capture.enabled && ((filter === "notes" && !collectionId) || !s.history.enabled);
  const repliesView = !notesView && s.history.replies && filter === "replies" && !collectionId;
  const padView = notesView || repliesView;
  const endEditRequest = useCallback(() => setEditId(null), []);
  useAutoGrow(captureRef, capture, QUICK_MAX_H);
  useEffect(() => {
    quickDraft = capture;
  }, [capture]);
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
      return [];
    }
    const turn = ++loads.current;
    const q = canSearch && query.trim() ? query.trim() : undefined;
    // Search looks everywhere, whatever is chosen at the side. Notes and Replies search themselves.
    const everywhere = q !== undefined && filter !== "notes" && filter !== "replies";
    const list = await api.getItems({
      filter: !s.history.enabled ? "notes" : everywhere ? (s.history.replies ? "any" : "all") : filter,
      query: q,
      collectionId: canCollections && !everywhere ? collectionId ?? undefined : undefined,
      source: everywhere ? undefined : source ?? undefined,
      limit: 1000,
      offset: 0,
    });
    api.getCounts().then(setCounts);
    // A reply found by its name is most likely the one that's wanted.
    const named = (i: Item) => i.kind === "reply" && !!i.meta.title?.toLowerCase().includes(q!.toLowerCase());
    const found = everywhere ? [...list.filter(named), ...list.filter((i) => !named(i))] : list;
    // A slower, older search must not replace a newer one.
    if (turn !== loads.current) return found;
    setItems(found);
    shownFor.current = q ?? "";
    setLoaded(true);
    if (!q) {
      const now = `${filter}|${collectionId ?? ""}`;
      if (spilledRef.current !== now) {
        setOpening(true);
        setSwitched(true);
      }
      spilledRef.current = now;
      setSpilled(now);
    }
    return found;
  }, [filter, query, collectionId, source, canSearch, canCollections, s.history.enabled, s.history.replies, s.capture.enabled]);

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
    if (!popover) return;
    const away = (e: MouseEvent) => {
      if (!controlsRef.current?.contains(e.target as Node)) setPopover(null);
    };
    window.addEventListener("mousedown", away, true);
    return () => window.removeEventListener("mousedown", away, true);
  }, [popover]);

  useEffect(() => {
    api.queueGet().then(setQueue);
    return subscribeAll([onQueue(setQueue), onShelfClose(() => setKeepOpen(false))]);
  }, []);

  // While the permission is explained, System Settings must not become the app to paste into.
  useEffect(() => {
    void api.shelfSetKept(keepOpen && askPaste === null);
  }, [keepOpen, askPaste]);

  // Each time the shelf opens: reset selection, check permissions, focus what the user came for.
  useEffect(() => {
    setSelected(0);
    setMenu(null);
    setPreview(null);
    setPopover(null);
    setEditing(null);
    setKeysUsed(via === "hotkey");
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

  const seen = s.state.tipsSeen;
  const settledIn = Date.now() - s.state.onboardedAt > LATER_MS;
  const tips = [
    { id: "pocket", text: "Drag a card onto a pocket to keep it", on: s.notch.pockets },
    { id: "menu", text: "Right-click a card for more", on: true },
    { id: "type", text: s.capture.enabled ? "Just type: find a card, or save a note" : "Start typing to search", on: canSearch },
    { id: "drop", text: "Drop files on the notch to keep them", on: s.notch.dropIn },
    { id: "remind", text: "Write “call bank 5pm” as a task to get a reminder", on: s.capture.enabled && s.capture.reminders },
    { id: "private", text: "Right-click a card → Make Private to hide it", on: settledIn },
    { id: "hide", text: `Press ${shortcutLabel(s.shortcuts.hide)} to hide everything at once`, on: settledIn && s.shortcuts.hide !== "" },
    { id: "combine", text: "⇧-click cards to combine them", on: true },
    { id: "edit", text: "Press ⌘E to edit a copy, then paste it", on: s.history.editBeforePaste },
    { id: "drag", text: "Drag a card into any app", on: true },
    { id: "keep", text: "Paste several in a row: ⋯ → Keep open", on: s.notch.keepOpen },
    { id: "preview", text: "Press Space to look at a card up close", on: true },
    { id: "peek", text: "Rest on a pocket to paste straight from it", on: s.notch.pockets },
    { id: "choose", text: "Choose your own pockets in Settings → Notch", on: s.notch.pockets },
  ];
  // One tip each time the shelf opens. It counts once it has been on screen for a moment.
  useEffect(() => {
    const next = s.general.tips ? tips.find((t) => t.on && (seen[t.id] ?? 0) < TIP_TIMES) : undefined;
    setTipId(next?.id ?? null);
  }, [openCount]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Closed, or done without being told: never show it again. */
  const tipDone = useCallback(
    (id: string) => {
      setTipId((now) => (now === id ? null : now));
      if ((seen[id] ?? 0) < TIP_TIMES) void api.tipShown(id, TIP_TIMES);
    },
    [seen],
  );
  const reminds = items.some((i) => i.remindAt);
  useEffect(() => {
    if (query) tipDone("type");
    if (keepOpen) tipDone("keep");
    if (preview) tipDone("preview");
    if (editing) tipDone("edit");
    if (picks.length > 1) tipDone("combine");
    if (reminds) tipDone("remind");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query !== "", keepOpen, preview !== null, editing !== null, picks.length > 1, reminds]);

  // Whatever had focus can disappear with its tab; keys must keep working.
  useEffect(() => {
    if (document.activeElement === document.body) root.current?.focus();
  }, [filter, collectionId, source, items, picks, searchOpen]);

  useEffect(() => {
    void api.shelfSetInteractive(menu !== null || popover !== null || editing !== null || askPaste !== null || (capture.trim() !== "" && capFocus) || writing || (searchOpen && query !== ""));
  }, [menu, popover, editing, askPaste, capture, capFocus, writing, searchOpen, query]);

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

  // Columns hold up to `rows` cards. With day labels, days before today start a new column.
  const labels = s.history.dayLabels && !(searchOpen && query.trim());
  const today = new Date().toDateString();
  const columns = useMemo(() => {
    const cols: { at: number; n: number; label?: string; divider?: boolean }[] = [];
    let last = "Today";
    items.forEach((item, i) => {
      const day = labels && !item.pinned ? dayGroup(item.lastUsedAt) : "Today";
      const label = day !== last && day !== "Today" ? day : undefined;
      const divider = i > 0 && !item.pinned && items[i - 1].pinned && !label;
      const col = cols[cols.length - 1];
      if (!col || col.n === rows || label) cols.push({ at: i, n: 1, label, divider });
      else col.n += 1;
      last = day;
    });
    return cols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, labels, rows, today]);
  const colOf = (i: number) => Math.max(0, columns.findIndex((c) => i < c.at + c.n));
  const lead = (c: number) => (columns[c]?.label ? LABEL : columns[c]?.divider ? DIVIDER : 0);
  const virt = useVirtualizer({
    horizontal: true,
    count: columns.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (c) => cardW + GAP + lead(c),
    paddingStart: RING,
    paddingEnd: FADE,
    scrollPaddingStart: RING,
    scrollPaddingEnd: FADE,
    overscan: 4,
  });

  useEffect(() => {
    virt.measure();
  }, [cardW, columns, virt]);

  useEffect(() => {
    if (items.length) virt.scrollToIndex(colOf(selected), { align: "auto" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, columns, virt]);

  const handleError = useCallback(
    (e: unknown) => {
      const msg = api.errorText(e);
      if (msg === "cancelled") return;
      if (msg === "locked") {
        say("Unlock Notchboard first.");
      } else if (msg === "no_accessibility") {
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
      if (item.sensitive || item.kind === "image" || item.kind === "file" || item.kind === "reply") return say("Only text, links, code, colours and notes can be combined.");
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
        else if (a === "private") {
          await api.setPrivate(item.id, !item.sensitive);
          tipDone("private");
          if (item.sensitive) say("No longer private.");
          else if ((await api.lockState()).password) say("Private now. Touch ID or your Mac password shows it.");
          else say("Hidden, but your Mac has no password, so anyone can show it.");
        } else if (a === "preview") setPreview(item);
        else if (a === "pick") togglePick(item);
        else if (a === "toReply") {
          await api.saveReply({ name: "", text: await api.getItemText(item.id) });
          say("Saved to Replies.");
        } else if (a === "imageText") {
          if (pro) say("Reading the image…");
          await api.copyImageText(item.id);
          setNotice(null);
        } else if (a === "toNote" || a === "toTask") {
          await api.saveNote({ task: a === "toTask", text: await api.getItemText(item.id), tags: [], pinned: false });
        } else if (a === "edit") {
          if (item.kind === "note" || item.kind === "task" || item.kind === "reply") {
            setSearchOpen(false);
            setQuery("");
            setSource(null);
            setFilter(item.kind === "reply" ? "replies" : "notes");
            setCollectionId(null);
            setEditId(item.id);
          } else if (!s.history.editBeforePaste) say("Turn on editing in Settings → Clipboard.");
          else if (canEdit(item)) setEditing(item);
          else say(item.sensitive ? "Private copies can't be edited." : "Only text can be edited.");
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
        return true;
      } catch (e) {
        if (api.errorText(e) === "no_accessibility" && !askedToPaste) {
          askedToPaste = true;
          setAskPaste({ item });
        } else handleError(e);
        return false;
      }
    },
    [handleError, remove, say, togglePick, tipDone, pro, s.history.editBeforePaste],
  );

  async function takeLatest(path: string, paste: boolean) {
    setPopover(null);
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

  function closeAfterCopy() {
    if (s.history.closeShelfOnCopy && !keepOpen) void api.shelfClose(true);
  }

  function closeEditor() {
    setEditing(null);
    root.current?.focus();
  }

  async function finishEdit(text: string, paste: boolean) {
    try {
      await (paste ? api.pasteText(text) : api.copyText(text));
      closeEditor();
      if (!paste) closeAfterCopy();
    } catch (e) {
      closeEditor();
      if (api.errorText(e) === "no_accessibility" && !askedToPaste) {
        askedToPaste = true;
        setAskPaste({ item: null });
      } else handleError(e);
    }
  }

  async function copyPicks() {
    try {
      const texts = await Promise.all(picks.map((id) => api.getItemText(id)));
      await api.copyText(texts.filter(Boolean).join("\n"));
      setPicks([]);
      closeAfterCopy();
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
    const card = noteRef.current?.getBoundingClientRect();
    noteFrom.current = card ? { x: card.x, y: card.y } : null;
    try {
      if (quickTask && !s.capture.prefixes) await api.saveNote({ task: true, text, tags: [], pinned: false });
      else await api.capture(quickTask && !/^t /i.test(text) ? `t ${text}` : text);
      setCapture("");
    } catch (e) {
      handleError(e);
    }
  }

  /** Save what was typed in the search field as a note. */
  async function keepTyped() {
    const text = query.trim();
    if (!text) return;
    try {
      await api.capture(text);
      setSearchOpen(false);
      setQuery("");
      root.current?.focus();
    } catch (e) {
      handleError(e);
    }
  }

  async function enterSearch(e: { metaKey: boolean; altKey: boolean; shiftKey: boolean }) {
    if (e.metaKey && canKeep) return void keepTyped();
    // The cards on screen can still be those of the letter before.
    const found = shownFor.current === query.trim() ? items : await load();
    if (found[0]) {
      root.current?.focus();
      activate(found[0], { ...e, metaKey: false });
    } else if (canKeep) void keepTyped();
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
      else if (popover) setPopover(null);
      else if (editing) closeEditor();
      else if (e.target === noteRef.current) root.current?.focus();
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
    if (askPaste || editing) return;
    if (e.metaKey && (e.code === "BracketLeft" || e.code === "BracketRight") && places.length > 1) {
      e.preventDefault();
      const i = Math.max(0, placeOrder.findIndex((t) => t.on));
      placeOrder[(i + (e.code === "BracketRight" ? 1 : placeOrder.length - 1)) % placeOrder.length].go();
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
      if (typing) root.current?.focus();
      else if (e.shiftKey && showNote) noteRef.current?.focus();
      else if (s.notch.pockets) root.current?.querySelector<HTMLElement>("nav [aria-current]")?.focus();
      else if (showCapture) captureRef.current?.focus();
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
    if (e.metaKey && e.key.toLowerCase() === "e") {
      const target = preview ?? (padView ? null : items[selected]);
      if (target) {
        e.preventDefault();
        setPreview(null);
        void act(target, "edit");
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
    const step = (across: number, down: number) => {
      e.preventDefault();
      setKeysUsed(true);
      const c = colOf(selected);
      const next = columns[c + across];
      if (!next) {
        if (across < 0) noteRef.current?.focus();
        return;
      }
      const row = selected - columns[c].at + down;
      if (row >= 0) setSelected(next.at + Math.min(row, next.n - 1));
    };
    switch (e.key) {
      case "ArrowRight":
        if (e.metaKey && item?.pinned) return void movePin(item, 1);
        return step(1, 0);
      case "ArrowLeft":
        if (e.metaKey && item?.pinned) return void movePin(item, -1);
        return step(-1, 0);
      case "ArrowDown":
        return grid ? step(0, 1) : undefined;
      case "ArrowUp":
        return grid ? step(0, -1) : undefined;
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
    // Just start typing to search. Without search it goes on the blank note.
    const letter = e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey;
    if (!canSearch && letter && showNote) {
      e.preventDefault();
      setCapture((c) => c + e.key);
      noteRef.current?.focus();
      return;
    }
    if (canSearch && letter) {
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
    setSelected(0);
  }

  function openNotepad() {
    setSearchOpen(false);
    setQuery("");
    goTo("notes");
    setPadFocus((n) => n + 1);
  }

  // Collections with a pocket of their own come first.
  const intoCollections: Target[] = [...(canCollections ? collections : [])]
    .sort((a, b) => Number(s.notch.pocketList.includes(`c:${b.id}`)) - Number(s.notch.pocketList.includes(`c:${a.id}`)))
    .slice(0, 3)
    .map((c) => ({ key: `c:${c.id}`, label: c.name, icon: c.emoji ? <span>{c.emoji}</span> : <Folder className="size-3.5" /> }));

  /** What a lifted card can become; the pockets show these while it is held. */
  function targetsFor(item: Item): Target[] {
    const text = !item.sensitive && !["image", "file"].includes(item.kind);
    const isNote = item.kind === "note" || item.kind === "task";
    return [
      ...(s.history.pinsEnabled && item.kind !== "reply" ? [{ key: "pin", label: item.pinned ? "Unpin" : "Pin it", icon: <PinLine className="size-3.5" /> }] : []),
      ...(text && !isNote && s.capture.enabled
        ? [
            { key: "toNote", label: "Note", icon: <Pencil className="size-3.5" /> },
            { key: "toTask", label: "Task", icon: <TaskCheck className="size-3.5" /> },
          ]
        : []),
      ...(text && item.kind !== "reply" && s.history.replies ? [{ key: "toReply", label: "Reply", icon: <Bubble className="size-3.5" /> }] : []),
      ...intoCollections.slice(0, 2),
    ];
  }

  /** What something from another app can become. */
  function dropTargets(files: boolean): Target[] {
    return [
      { key: "keep", label: "Keep", icon: <Grid className="size-3.5" /> },
      ...(s.history.pinsEnabled ? [{ key: "pin", label: "Pin it", icon: <PinLine className="size-3.5" /> }] : []),
      ...(!files && s.capture.enabled
        ? [
            { key: "toNote", label: "Note", icon: <Pencil className="size-3.5" /> },
            { key: "toTask", label: "Task", icon: <TaskCheck className="size-3.5" /> },
          ]
        : []),
      ...(!files && s.history.replies ? [{ key: "toReply", label: "Reply", icon: <Bubble className="size-3.5" /> }] : []),
      ...intoCollections.slice(0, files ? 3 : 1),
    ];
  }

  /** The pocket at a point of the window. */
  const pocketAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-pocket]")?.dataset.pocket ?? null;

  function carry(at: { x: number; y: number } | null) {
    setLifted((l) => (!l || l.caught ? l : at ? { ...l, ...at, over: pocketAt(at.x, at.y) } : { ...l, over: null }));
  }

  function land(at: { x: number; y: number }) {
    const item = lifted?.item;
    const over = pocketAt(at.x, at.y);
    if (!item || !over) return setLifted(null);
    tipDone("pocket");
    setLifted({ item, ...at, over, caught: true });
    window.setTimeout(() => setLifted(null), animated ? 380 : 0);
    const collection = over.startsWith("c:") ? collections.find((c) => c.id === over.slice(2)) : undefined;
    void act(item, collection ? { collection: collection.id } : (over as MenuAction)).then((ok) => {
      if (!ok) return;
      if (collection) say(`Added to ${collection.name}.`);
      else if (over === "pin") say(item.pinned ? "Unpinned." : "Pinned.");
    });
  }
  function dropOver(at: DropAt | null) {
    setDropping((d) => (d?.caught ? d : at && { ...at, over: pocketAt(at.x, at.y) ?? "keep" }));
  }

  function dropLand(at: DropAt) {
    tipDone("drop");
    const over = pocketAt(at.x, at.y) ?? "keep";
    setDropping({ ...at, over, caught: true });
    window.setTimeout(() => setDropping(null), animated ? 380 : 0);
    void api.dropInto(over === "keep" ? undefined : over);
  }
  const held = useRef({ carry, land, dropOver, dropLand });
  held.current = { carry, land, dropOver, dropLand };

  // In the Mac app macOS runs the drag, so the card can also be taken out to another app.
  useEffect(() => subscribeAll([onCardOver((at) => held.current.carry(at)), onCardDrop((at) => held.current.land(at)), onDropOver((at) => held.current.dropOver(at)), onDropLand((at) => held.current.dropLand(at))]), []);

  function openMenu(item: Item, e: ReactMouseEvent) {
    const r = root.current!.getBoundingClientRect();
    tipDone("menu");
    setMenu({ item, x: e.clientX - r.left, y: e.clientY - r.top });
  }

  const collection = canCollections ? collections.find((c) => c.id === collectionId) : undefined;
  const searchAll = searchOpen && query.trim() !== "" && !padView;
  const show = (f: Filter, collection: string | null = null) => {
    setSearchOpen(false);
    setQuery("");
    goTo(f, collection);
  };
  const places = [
    ...SIDE.filter(({ id }) => {
      if (id === "notes") return s.capture.enabled;
      if (!s.history.enabled) return false;
      if (id === "replies") return s.history.replies;
      const chosen = s.notch.pockets && s.notch.pocketList.includes(id);
      if (id === "pinned") return s.history.pinsEnabled && (chosen || !!counts?.pinned || filter === id);
      return id === "all" || chosen || !!counts?.[id as "link"] || filter === id;
    }).map(({ id, label, Icon, gap }) => ({
      key: id as string,
      label,
      icon: <Icon className="size-3.5" />,
      gap,
      count: id === "notes" ? counts?.todo : id === "all" || id === "replies" ? undefined : counts?.[id as "link"],
      title: id === "notes" && counts?.todo ? `${counts.todo} to do` : undefined,
      on: s.history.enabled ? (searchAll ? id === "all" : !collection && filter === id) : id === "notes",
      go: () => show(id),
    })),
    ...(canCollections && s.history.enabled ? collections : []).map((c, i) => ({
      key: `c:${c.id}`,
      label: c.name,
      icon: c.emoji ? <span className="flex size-3.5 items-center justify-center text-[11px] leading-none">{c.emoji}</span> : <Folder className="size-3.5" />,
      gap: i === 0,
      count: undefined,
      title: c.name,
      on: !searchAll && collection?.id === c.id,
      go: () => show("all", c.id),
    })),
  ];
  const chosen = s.notch.pocketList.flatMap((k) => places.find((p) => p.key === k) ?? []);
  const pockets = [...chosen, ...places.filter((p) => p.on && !chosen.includes(p))];
  const placeOrder = s.notch.pockets ? [...chosen, ...places.filter((p) => !chosen.includes(p))] : places;
  const showCapture = s.capture.enabled && s.capture.inShelf && !s.notch.pockets;
  const canKeep = s.capture.enabled && !padView;
  const showNote = s.capture.enabled && s.capture.inShelf && s.notch.pockets && s.history.enabled && !padView && !searchOpen;
  const noteW = grid ? cardW : 150;
  const needAx = s.history.numberPaste && perms && !perms.accessibility;

  const smart = pocket && !searchOpen && filter === pocket && !collectionId && tipId ? `Opened here for ${app}` : undefined;
  const tip = !padView && !searchOpen && items.length > 1 && !smart ? tips.find((t) => t.id === tipId)?.text : undefined;
  const tipShows = tip !== undefined;
  useEffect(() => {
    if (!tipShows || !tipId) return;
    const t = window.setTimeout(() => void api.tipShown(tipId, (seen[tipId] ?? 0) + 1), 3000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCount, tipId, tipShows]);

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
    ) : query.trim() && canKeep ? (
      <EmptyState text={`Nothing matches “${query.trim().slice(0, 60)}”.`}>
        <button className="btn btn-primary mt-1" onClick={() => void keepTyped()}>
          Save it as a {s.capture.prefixes && /^t /i.test(query) ? "task" : "note"}
          <span className="font-normal opacity-80">{"↩\u{FE0E}"}</span>
        </button>
      </EmptyState>
    ) : (
      <EmptyState text={query ? `Nothing matches “${query}”.` : filter === "all" ? "Your pocket is empty. Copy something to fill it." : "Nothing here yet."} />
    );
  }

  const isTask = quickTask || (s.capture.prefixes && /^t /i.test(capture));
  function toggleTask() {
    setQuickTask(!isTask);
    if (isTask) setCapture((c) => c.replace(/^t /i, ""));
    (noteRef.current ?? captureRef.current)?.focus();
  }
  const queueOn = !!queue && (queue.collecting || queue.left > 0);
  const keep = {
    label: keepOpen ? "Stop keeping open" : "Keep open",
    icon: <PinLine className="size-3.5" />,
    on: keepOpen,
    run: () => setKeepOpen(!keepOpen),
  };
  const order = {
    label: queueOn ? "Stop pasting in order" : "Paste in order",
    icon: <InOrder className="size-3.5" />,
    on: queueOn,
    run: () => void (queueOn ? api.queueClear() : startQueue()),
  };
  const pause = {
    label: s.state.paused ? "Resume saving copies" : "Pause saving copies",
    icon: s.state.paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />,
    on: s.state.paused,
    run: () => void api.setPaused(!s.state.paused),
  };
  const more: MoreEntry[] = [
    ...(s.notch.pockets ? places.filter((p) => !pockets.includes(p)).map((p) => ({ label: p.label, icon: p.icon, keys: p.count ? String(p.count) : undefined, run: p.go })) : []),
    ...(s.notch.keepOpen ? [{ ...keep, hint: keepOpen ? undefined : "Paste several things in a row" }] : []),
    ...(s.history.queue && s.history.enabled ? [{ ...order, pro: !pro, hint: queueOn ? undefined : `Copy several things, then press ${nextKey}` }] : []),
    { ...pause, keys: shortcutLabel(s.shortcuts.pause) },
    { label: "Settings", icon: <Gear className="size-3.5" />, keys: "⌘,", run: () => void api.openSettings() },
  ];
  const controls = (
    <div ref={controlsRef} className="flex shrink-0 items-center gap-0.5">
      {/* What is on shows here, so it isn't forgotten. */}
      {[keep, order, pause].filter((c) => c.on).map((c) => (
        <IconButton key={c.label} title={c.label} on onClick={c.run}>
          {c.icon}
        </IconButton>
      ))}
      {canSearch && (
        <IconButton
          title="Search ⌘F"
          onClick={() => {
            setPopover(null);
            setSearchOpen((o) => !o);
            setQuery("");
            requestAnimationFrame(() => searchRef.current?.focus());
          }}
        >
          <Search className="size-3.5" />
        </IconButton>
      )}
      {s.history.latestFiles && s.history.enabled && (
        <div className="relative">
          <IconButton title="Last screenshot and download" on={popover === "latest"} onClick={() => setPopover(popover === "latest" ? null : "latest")}>
            <Inbox className="size-3.5" />
          </IconButton>
          {popover === "latest" && <LatestFiles onUse={(path, paste) => void takeLatest(path, paste)} />}
        </div>
      )}
      <div className="relative">
        <IconButton title="More" on={popover === "more"} onClick={() => setPopover(popover === "more" ? null : "more")}>
          <More className="size-3.5" />
        </IconButton>
        {popover === "more" && <MoreMenu entries={more} onClose={() => setPopover(null)} />}
      </div>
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
    <div ref={root} tabIndex={-1} className="relative flex h-full flex-col gap-2 px-4 pt-2.5 pb-3.5 outline-none" style={accentStyle(s.notch.accentColor)} onKeyDown={onKeyDown}>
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

      {strip === 0 && (
        <div className="flex h-6 shrink-0 items-center justify-between">
          <span className="flex items-center gap-1.5 text-[12px] font-semibold tracking-tight">
            <Logo className="size-[18px]" />
            Notchboard
            <span className="ml-1.5">{unlock}</span>
          </span>
          {controls}
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-3">
        {places.length > 1 && !s.notch.pockets && (
          <nav aria-label="Show" className="no-scrollbar -ml-1.5 flex w-[112px] shrink-0 flex-col gap-px overflow-y-auto">
            {places.map(({ key, ...p }) => (
              <SideItem key={key} {...p} />
            ))}
          </nav>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {(searchOpen || source) && (
            <div className="flex h-7 shrink-0 items-center gap-2 rounded-lg bg-ink/[0.07] pr-1 pl-2.5">
              {searchOpen ? (
                <>
                  <Search className="size-3.5 shrink-0 text-[var(--accent)]" />
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setSelected(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        root.current?.focus();
                      } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void enterSearch(e);
                      }
                    }}
                    placeholder={canKeep ? "Search, or write a note" : "Search, or try “images today” or “safari links”"}
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink/60"
                  />
                  {canKeep && query.trim() && items.length > 0 && (
                    <button className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={() => void keepTyped()}>
                      Save as note
                      <span className="font-normal opacity-70">{"⌘↩\u{FE0E}"}</span>
                    </button>
                  )}
                </>
              ) : (
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink/75">
                  Copied from <b className="font-semibold text-ink">{source}</b>
                </span>
              )}
              <button
                aria-label={searchOpen ? "Close search" : "Show all apps"}
                title={searchOpen ? "Close search" : "Show all apps"}
                className="rounded-md p-1.5 text-ink/65 hover:bg-ink/10 hover:text-ink"
                onClick={() => {
                  if (!searchOpen) return goTo(filter, collectionId, null);
                  setSearchOpen(false);
                  setQuery("");
                  root.current?.focus();
                }}
              >
                <Close className="size-2.5" />
              </button>
            </div>
          )}

          <div ref={area} className={`relative min-h-0 flex-1 ${padView ? "flex" : "-m-1"}`}>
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
              <RepliesView items={items} searching={searchOpen} editId={editId} onEditStarted={endEditRequest} onPaste={(i) => void act(i, "paste")} onBusy={setWriting} onError={handleError} say={say} />
            ) : (
              <>
              {showNote && (
                <BlankNote
                  field={noteRef}
                  text={capture}
                  task={isTask}
                  reminders={s.capture.reminders}
                  width={noteW}
                  height={rows * cardH + (rows - 1) * GAP}
                  left={RING}
                  animated={animated && opening}
                  onText={setCapture}
                  onTask={toggleTask}
                  onFocus={setCapFocus}
                  onSave={() => void submitCapture()}
                />
              )}
              <div className="h-full" style={{ marginLeft: showNote ? noteW + GAP : 0 }}>
              {empty ?? (
              <div
                key={s.notch.pockets ? spilled : undefined}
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
                      style={{ top: RING, left: col.start + lead(col.index), gap: GAP, height: rows * cardH + (rows - 1) * GAP }}
                    >
                      {columns[col.index].divider && <span className="absolute top-2 bottom-2 w-px bg-ink/15" style={{ left: -DIVIDER / 2 - 1 }} />}
                      {columns[col.index].label && (
                        <span className="absolute inset-y-0 flex rotate-180 items-center justify-center text-[11px] leading-4 font-semibold text-ink/65 [writing-mode:vertical-rl]" style={{ left: -LABEL + 1, width: 16 }}>
                          {columns[col.index].label}
                        </span>
                      )}
                      {Array.from({ length: columns[col.index].n }, (_, r) => {
                        const idx = columns[col.index].at + r;
                        const item = items[idx];
                        if (!item) return null;
                        return (
                          <Card
                            key={item.id}
                            item={item}
                            selected={idx === selected}
                            quiet={!keysUsed}
                            number={cmdHeld && pro && s.history.numberPaste && idx < 9 ? idx + 1 : undefined}
                            compact={grid}
                            width={cardW}
                            height={cardH}
                            animated={animated}
                            dealDelay={animated && opening ? idx * DEAL_STEP : null}
                            picked={picks.includes(item.id) ? picks.indexOf(item.id) + 1 : undefined}
                            onSelect={() => {
                              setSelected(idx);
                              setKeysUsed(false);
                            }}
                            onActivate={(e) => activate(item, e)}
                            onMenu={(e) => openMenu(item, e)}
                            onToggleTask={() => void api.toggleTask(item.id)}
                            pinsEnabled={s.history.pinsEnabled}
                            imageText={s.history.imageText}
                            clickPastes={clickPastes}
                            onQuick={(a) => void act(item, a)}
                            onSource={source ? undefined : () => goTo(filter, collectionId, item.sourceName ?? null)}
                            onError={handleError}
                            onLift={s.notch.pockets && !item.sensitive ? (e) => setLifted({ item, x: e.clientX, y: e.clientY, over: null }) : undefined}
                            onLand={() => {
                              tipDone("drag");
                              window.setTimeout(() => setLifted((l) => (l?.caught ? l : null)), 250);
                            }}
                            fromPocket={(s.notch.pockets && switched) || rise}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
              )}
              </div>
              </>
            )}
            <AnimatePresence>
              {message && (
                <motion.div
                  className={`absolute bottom-2.5 z-30 flex left-1/2 max-w-[92%] items-center gap-3 rounded-lg bg-(--popover) px-3 py-1.5 text-[12px] whitespace-nowrap text-ink shadow-[0_4px_16px_rgba(0,0,0,0.35)]`}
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

          <div className={`shrink-0 items-end gap-4 ${s.notch.pockets ? "" : "min-h-7"} ${padView || (s.notch.pockets && (!!empty || !(picks.length || queueOn || needAx || tip || smart))) ? "hidden" : "flex"}`}>
            {showCapture && (picks.length === 0 || capture.trim() !== "") && (
              <div className="relative flex min-w-0 flex-1">
                <button
                  title={isTask ? "Saving as a task. Click for a note" : "Saving as a note. Click for a task"}
                  aria-label={isTask ? "Switch to note" : "Switch to task"}
                  className="absolute top-0.5 left-1 z-10 rounded-md p-[5px] text-[var(--accent)] hover:bg-ink/10"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={toggleTask}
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
                  className={`${capture.trim() ? "pr-26" : "pr-2"} notes-scroll min-h-7 w-full motion-safe:transition-[height] motion-safe:duration-150 shrink-0 resize-none rounded-lg bg-ink/[0.07] py-1.5 pl-8 text-[12px] leading-4 text-ink outline-none placeholder:text-ink/60 focus:bg-ink/[0.1]`}
                />
                {capture.trim() && (
                  <button className="btn btn-sm btn-primary absolute right-0.5 bottom-0.5" onMouseDown={(e) => e.preventDefault()} onClick={() => void submitCapture()}>
                    {isTask ? "Save task" : "Save note"}
                    <span className="font-normal opacity-80">{"↩\u{FE0E}"}</span>
                  </button>
                )}
              </div>
            )}
            {!capFocus && !empty && (picks.length > 0 || queueOn || needAx || tip || smart) && (
              <span className={`ml-auto flex shrink-0 items-center gap-3 ${s.notch.pockets && !picks.length && !queueOn && !needAx ? "h-5" : "h-7"}`}>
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
                ) : smart ? (
                  <span className="flex items-center gap-2 text-[12px] text-ink/70">
                    {smart}
                    <button className="rounded-md px-1.5 font-semibold text-[var(--accent)] hover:bg-ink/10" onClick={() => show("all")}>
                      Show all
                    </button>
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-[12px] text-ink/70">
                    <b className="mr-0.5 font-semibold text-[var(--accent)]">Tip</b>
                    {tip}
                    <button
                      aria-label="Don't show this tip again"
                      title="Don't show this tip again"
                      className="rounded-md p-1.5 hover:bg-ink/10 hover:text-ink"
                      onClick={() => tipId && tipDone(tipId)}
                    >
                      <Close className="size-2" />
                    </button>
                  </span>
                )}
              </span>
            )}
          </div>
        </div>
      </div>

      {s.notch.pockets && places.length > 1 && <Pockets pockets={pockets} targets={lifted ? targetsFor(lifted.item) : dropping ? dropTargets(dropping.files) : null} over={(lifted ?? dropping)?.over ?? null} caught={(lifted?.caught && lifted.over) || (dropping?.caught && dropping.over) || null} animated={animated} accent={s.notch.accentColor} noteFrom={noteFrom} onUse={(item, e) => {
        tipDone("peek");
        activate(item, e);
      }} onLeave={() => root.current?.focus()} />}
      {lifted?.caught && (
        <motion.div
          className="pointer-events-none absolute z-50 h-[58px] w-[110px] rounded-[9px] bg-(--popover) bg-cover px-2 py-1.5 text-[11px] leading-[15px] font-semibold wrap-anywhere text-ink shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
          style={{ left: lifted.x - (root.current?.getBoundingClientRect().left ?? 0) - 55, top: lifted.y - (root.current?.getBoundingClientRect().top ?? 0) - 50, backgroundImage: lifted.item.thumb ? `url("${lifted.item.thumb}")` : undefined }}
          initial={{ scale: 0.8, rotate: 0 }}
          animate={{ scale: 0.15, y: 36, opacity: 0, rotate: 0 }}
          transition={{ duration: 0.24, ease: "easeIn" }}
        >
          {lifted.item.sensitive || lifted.item.thumb ? null : <span className="line-clamp-3">{lifted.item.meta.title ?? lifted.item.preview}</span>}
        </motion.div>
      )}

      <AnimatePresence>
        {dropping && !dropping.caught && (
          <motion.div
            className={`absolute inset-x-2 top-2 z-40 flex items-center justify-center gap-3 rounded-[18px] ${s.notch.pockets && places.length > 1 ? "bottom-[68px]" : "bottom-2"} bg-(--popover) text-[15px] font-semibold text-ink outline-2 -outline-offset-8 outline-[var(--accent)] outline-dashed`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            <motion.span className="text-[var(--accent)]" animate={animated ? { y: [0, 5, 0] } : undefined} transition={{ repeat: Infinity, duration: 1 }}>
              <Logo className="size-10" />
            </motion.span>
            {s.notch.pockets && places.length > 1 ? "Drop it here, or on a pocket below" : "Drop it in your pocket"}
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
      {preview && (
        <Preview
          item={preview}
          onOpen={() => void act(preview, "open")}
          onEdit={
            s.history.editBeforePaste
              ? () => {
                  setPreview(null);
                  setEditing(preview);
                }
              : undefined
          }
          onClose={() => setPreview(null)}
        />
      )}
      {editing && <EditCard item={editing} onPaste={(t) => void finishEdit(t, true)} onCopy={(t) => void finishEdit(t, false)} onClose={closeEditor} onError={handleError} />}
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
          editing={s.history.editBeforePaste}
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

function IconButton({ title, hint, on, onClick, children }: { title: string; hint?: string; on?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      aria-label={hint ? `${title}: ${hint}` : title}
      className={`group/tip relative rounded-md p-1.5 transition-colors hover:bg-ink/10 hover:text-ink ${on ? "text-[var(--accent)]" : "text-ink/70"}`}
      onClick={onClick}
    >
      {children}
      <Tip title={title} hint={hint} />
    </button>
  );
}

function SideItem({ label, icon, count, title, on, gap, go }: { label: string; icon: React.ReactNode; count?: number; title?: string; on: boolean; gap?: boolean; go: () => void }) {
  return (
    <button
      title={title}
      aria-current={on || undefined}
      className={`relative flex h-6 shrink-0 items-center gap-2 rounded-md px-1.5 text-left text-[12px] transition-colors ${gap ? "mt-2" : ""} ${on ? "font-semibold text-ink" : "text-ink/70 hover:bg-ink/[0.06] hover:text-ink"}`}
      onClick={go}
    >
      {on && <motion.span layoutId="place" className="absolute inset-0 rounded-md bg-ink/[0.11]" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
      <span className={`relative shrink-0 ${on ? "text-[var(--accent)]" : ""}`}>{icon}</span>
      <span className="relative min-w-0 flex-1 truncate">{label}</span>
      {!!count && <span className="relative text-[11px] font-normal text-ink/55 tabular-nums">{count}</span>}
    </button>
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
