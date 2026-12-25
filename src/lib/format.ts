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

/** The part of the history a card belongs to. */
export function dayGroup(ms: number, now = new Date()): string {
  const day = (back: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).getTime();
  return ms >= day(0) ? "Today" : ms >= day(1) ? "Yesterday" : ms >= day(6) ? "Last 7 days" : "Older";
}

/** "Today 17:00", "Tomorrow 09:00", "Fri 09:00", "12 Jan 09:00" (in the Mac's own time format). */
export function whenLabel(ms: number, now = new Date()): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(d) - start(now)) / 86_400_000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Tomorrow ${time}`;
  if (days === -1) return `Yesterday ${time}`;
  if (days > 1 && days < 7) return `${d.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${time}`;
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

/** "#FF5733" → rgb() and hsl() strings; null when it isn't a plain hex colour. */
export function colorFormats(hex: string): { rgb: string; hsl: string } | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let hue = 0;
  if (d !== 0) {
    if (max === r / 255) hue = ((g - b) / 255 / d) % 6;
    else if (max === g / 255) hue = (b - r) / 255 / d + 2;
    else hue = (r - g) / 255 / d + 4;
  }
  const deg = Math.round((hue * 60 + 360) % 360);
  return { rgb: `rgb(${r}, ${g}, ${b})`, hsl: `hsl(${deg}, ${Math.round(sat * 100)}%, ${Math.round(l * 100)}%)` };
}
