export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d === 1) return "Yesterday";
  if (d < 7) return `${d}d`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function bytes(n?: number): string {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const SYMBOLS: Record<string, string> = {
  alt: "⌥",
  option: "⌥",
  shift: "⇧",
  control: "⌃",
  ctrl: "⌃",
  super: "⌘",
  cmd: "⌘",
  command: "⌘",
  commandorcontrol: "⌘",
  cmdorctrl: "⌘",
  space: "Space",
  enter: "↩",
  backspace: "⌫",
  escape: "⎋",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
};

/** "Alt+Shift+KeyP" → "⌥⇧P" */
export function shortcutLabel(accel: string): string {
  if (!accel) return "—";
  return accel
    .split("+")
    .map((part) => {
      const p = part.trim();
      const lower = p.toLowerCase();
      if (SYMBOLS[lower]) return SYMBOLS[lower];
      if (/^key[a-z]$/i.test(p)) return p.slice(3).toUpperCase();
      if (/^digit\d$/i.test(p)) return p.slice(5);
      return p.length === 1 ? p.toUpperCase() : p;
    })
    .join("");
}

/** Build an accelerator from a keydown event; null while only modifiers are held. */
export function accelFromEvent(e: KeyboardEvent): string | null {
  if (["Meta", "Shift", "Alt", "Control"].includes(e.key)) return null;
  const mods: string[] = [];
  if (e.metaKey) mods.push("Super");
  if (e.ctrlKey) mods.push("Control");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (mods.length === 0) return null;
  return [...mods, e.code].join("+");
}
