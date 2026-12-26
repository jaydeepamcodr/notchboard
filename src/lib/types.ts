export type Kind = "text" | "link" | "image" | "file" | "color" | "code" | "note" | "task" | "reply";
export type ConfirmKind = Exclude<Kind, "reply"> | "sensitive" | "cleared" | "warning";

export interface ConfirmPayload {
  kind: ConfirmKind;
  label: string;
  preview?: string;
  hex?: string;
  sourceName?: string;
  sourceBundle?: string;
  clearsIn?: number;
}

/** Logical points. window* are screen coordinates; notch* are relative to the notch window. */
export interface Geometry {
  hasNotch: boolean;
  screenX: number;
  screenY: number;
  screenW: number;
  screenH: number;
  notchX: number;
  notchW: number;
  notchH: number;
  windowX: number;
  windowY: number;
  windowW: number;
  windowH: number;
  scale: number;
}

export type Appearance = "system" | "light" | "dark";

export interface Settings {
  version: number;
  general: {
    launchAtLogin: boolean;
    showMenuBarIcon: boolean;
    sounds: boolean;
    haptics: boolean;
    appearance: Appearance;
    tips: boolean;
  };
  notch: {
    enabled: boolean;
    openOnHover: boolean;
    hoverDelayMs: number;
    closeDelayMs: number;
    showBadge: boolean;
    dropIn: boolean;
    hideInFullscreen: boolean;
    externalDisplays: boolean;
    display: "builtin" | "main" | "all";
    theme: "dark" | "glass" | "color";
    accentColor: string;
    animation: "spring" | "fade" | "minimal";
    layout: "row" | "grid";
    keepOpen: boolean;
    pockets: boolean;
    pocketList: string[];
    smartPocket: boolean;
  };
  confirm: {
    enabled: boolean;
    showPreview: boolean;
    durationMs: number;
    showSourceIcon: boolean;
    confirmOwnCopies: boolean;
    sound: "none" | "pop" | "tick";
  };
  history: {
    enabled: boolean;
    maxItems: number;
    retentionDays: number;
    saveImages: boolean;
    keepOriginalImages: boolean;
    saveFiles: boolean;
    saveRichText: boolean;
    dedupe: boolean;
    pinsEnabled: boolean;
    collections: boolean;
    search: boolean;
    numberPaste: boolean;
    plainTextDefault: boolean;
    cleanUrls: boolean;
    trimWhitespace: boolean;
    fetchLinkTitles: boolean;
    closeShelfOnCopy: boolean;
    replies: boolean;
    imageText: boolean;
    queue: boolean;
    textFixes: boolean;
    restoreClipboard: boolean;
    clickPastes: boolean;
    latestFiles: boolean;
    editBeforePaste: boolean;
    dayLabels: boolean;
  };
  capture: {
    enabled: boolean;
    inShelf: boolean;
    hotkeyEnabled: boolean;
    prefixes: boolean;
    export: "none" | "notes" | "reminders" | "markdown";
    markdownPath: string;
    remindersList: string;
    copyAfterCapture: boolean;
    reminders: boolean;
    reminderSound: boolean;
  };
  privacy: {
    detectSensitive: boolean;
    ignorePasswordManagers: boolean;
    sensitiveMode: "dont_store" | "masked" | "expiry";
    maskedExpirySec: number;
    autoClear: boolean;
    autoClearSec: number;
    ignoreApps: string[];
    patterns: {
      otp: boolean;
      card: boolean;
      pan: boolean;
      aadhaar: boolean;
      apiKeys: boolean;
      jwt: boolean;
      privateKey: boolean;
      entropy: boolean;
    };
    hideFromCapture: boolean;
    lock: "off" | "private" | "all";
    lockAfterMin: number;
  };
  shortcuts: { toggleShelf: string; capture: string; pause: string; pasteLast: string; pasteNext: string; hide: string };
  state: { paused: boolean; onboardingDone: boolean; lastSeenAt: number; tipsSeen: Record<string, number>; onboardedAt: number; hidden: boolean };
}

export interface Meta {
  chars?: number;
  lines?: number;
  domain?: string;
  hex?: string;
  width?: number;
  height?: number;
  size?: number;
  title?: string;
  large?: boolean;
}

export interface FileInfo {
  path: string;
  name: string;
  exists: boolean;
}

export interface Item {
  id: string;
  kind: Kind;
  preview: string;
  snippet: string;
  meta: Meta;
  thumb?: string;
  files: FileInfo[];
  sourceName?: string;
  sourceBundle?: string;
  sourceIcon?: string;
  createdAt: number;
  lastUsedAt: number;
  useCount: number;
  pinned: boolean;
  sensitive: boolean;
  expiresAt?: number;
  done: boolean;
  tags: string[];
  collectionId?: string;
  remindAt?: number;
}

export interface FileThumb {
  src: string;
  /** Only the file type's icon. */
  icon: boolean;
}

export interface Reminder {
  id: string;
  text: string;
  at: number;
}

export interface QueueState {
  /** New copies are added until the first paste. */
  collecting: boolean;
  left: number;
  total: number;
  next?: string | null;
}

export type TextFix = "upper" | "lower" | "title" | "json" | "blankLines" | "oneLine";

export interface NoteInput {
  /** Present when editing a saved note. */
  id?: string;
  task: boolean;
  text: string;
  tags: string[];
  pinned: boolean;
  /** Undo of a delete: save quietly, without confirming or exporting again. */
  restore?: boolean;
  done?: boolean;
  remindAt?: number;
}

export type Filter = "all" | "any" | "text" | "link" | "image" | "file" | "code" | "color" | "notes" | "replies" | "pinned";

export interface ListQuery {
  filter: Filter;
  query?: string;
  collectionId?: string;
  source?: string;
  limit: number;
  offset: number;
}

/** Something from another app is held over the shelf, or was dropped on it. */
export interface DropAt {
  x: number;
  y: number;
  files: boolean;
}

/** What needs Touch ID right now: the whole shelf, or only private cards. */
export interface LockState {
  all: boolean;
  private: boolean;
  /** This Mac has a password, so there is something to unlock with. */
  password: boolean;
}

export interface PrivacyReport {
  items: number;
  private: number;
  bytes: number;
  /** False when macOS did not give the key: copies are only kept until the app quits. */
  saved: boolean;
  tallies: { what: "since" | "private" | "password" | "ignored" | "cleared" | "refused" | "licence" | "titles"; n: number; lastAt: number }[];
}

export interface Counts {
  link: number;
  image: number;
  file: number;
  code: number;
  color: number;
  pinned: number;
  todo: number;
}

export interface Collection {
  id: string;
  name: string;
  emoji?: string | null;
  sort: number;
}

export interface LicenseStatus {
  valid: boolean;
  plan: "free" | "pro";
  email?: string;
  keyHint?: string;
  needsReconnect: boolean;
  devOverride: boolean;
}

export interface Permissions {
  accessibility: boolean;
  clipboard: "granted" | "ask" | "denied" | "default";
}

export interface LatestFile {
  path: string;
  name: string;
  at: number;
  thumb?: string | null;
}

export interface LatestFiles {
  screenshot: LatestFile | null;
  download: LatestFile | null;
  blocked: boolean;
}

export interface AppInfo {
  version: string;
  pro: boolean;
  dataDir: string;
}

export interface DragPayload {
  paths: string[];
  icon: string;
  text?: string;
}

export interface FullView {
  text?: string;
  image?: string;
  files: Item["files"];
}

export interface RunningApp {
  bundle: string;
  name: string;
}

export type OpenVia = "hover" | "hotkey" | "capture" | "tray" | "click" | "drop" | "permission";
