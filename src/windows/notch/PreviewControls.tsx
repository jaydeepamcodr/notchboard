import * as bus from "../../lib/bus";
import type { ConfirmPayload, Geometry } from "../../lib/types";

/** Browser-only helpers: simulate copies and switch between a notched and a non-notched screen. */

export const PREVIEW_NOTCH: Geometry = {
  hasNotch: true,
  screenX: 0,
  screenY: 0,
  screenW: 1512,
  screenH: 982,
  notchX: 220,
  notchW: 200,
  notchH: 32,
  windowX: 436,
  windowY: 0,
  windowW: 640,
  windowH: 320,
  scale: 2,
};

const PREVIEW_PILL: Geometry = { ...PREVIEW_NOTCH, hasNotch: false, notchX: 230, notchW: 180, notchH: 0 };

const SAMPLES: ConfirmPayload[] = [
  { kind: "text", label: "Text copied (42 chars)", preview: "Dear Bill, the build is ready for…", sourceName: "Mail" },
  { kind: "link", label: "Link copied", preview: "github.com/tauri-apps/tauri", sourceName: "Safari" },
  { kind: "image", label: "Image copied", preview: "1200×800", sourceName: "Preview" },
  { kind: "file", label: "3 files copied", sourceName: "Finder" },
  { kind: "color", label: "Color copied", preview: "#FF5733", hex: "#FF5733", sourceName: "Figma" },
  { kind: "code", label: "Code copied · 12 lines", preview: "fn main() {", sourceName: "Code" },
  { kind: "sensitive", label: "Sensitive copied", preview: "clears in 30s", clearsIn: 30 },
  { kind: "warning", label: "Couldn't save to Notes", preview: "Allow Automation in System Settings" },
  { kind: "cleared", label: "Clipboard cleared" },
];

interface Props {
  geometry: Geometry;
  setGeometry: (g: Geometry) => void;
  onConfirm: (p: ConfirmPayload) => void;
  shelfOpen: boolean;
  onToggleShelf: () => void;
}

export default function PreviewControls({ geometry, setGeometry, onConfirm, shelfOpen, onToggleShelf }: Props) {
  return (
    <div className="absolute bottom-4 left-4 flex max-w-[600px] flex-wrap gap-2 rounded-xl bg-white/80 p-3 text-xs shadow-lg">
      <span className="w-full font-semibold text-black/70">Browser preview — simulate a copy:</span>
      {SAMPLES.map((s) => (
        <button
          key={s.kind}
          className="rounded-md bg-black/80 px-2 py-1 text-white hover:bg-black"
          onClick={() => onConfirm(s)}
        >
          {s.kind}
        </button>
      ))}
      <button className="rounded-md bg-blue-600 px-2 py-1 text-white" onClick={onToggleShelf}>
        {shelfOpen ? "Close shelf" : "Open shelf"}
      </button>
      <button className="rounded-md bg-black/80 px-2 py-1 text-white" onClick={() => bus.emit("reminder:changed", { id: "m7", text: "call bank", at: Date.now() })}>
        reminder
      </button>
      <button
        className="rounded-md bg-black/80 px-2 py-1 text-white"
        onClick={() => {
          bus.emit("drop:over", { x: 300, y: 100, files: false });
          window.setTimeout(() => bus.emit("drop:over", null), 3000);
        }}
      >
        drag over
      </button>
      <a className="rounded-md border border-black/30 px-2 py-1 text-black/80" href="#/settings" target="_blank">
        Settings window
      </a>
      <a className="rounded-md border border-black/30 px-2 py-1 text-black/80" href="#/onboarding" target="_blank">
        Onboarding
      </a>
      <button
        className="rounded-md border border-black/30 px-2 py-1 text-black/80"
        onClick={() => setGeometry(geometry.hasNotch ? PREVIEW_PILL : PREVIEW_NOTCH)}
      >
        {geometry.hasNotch ? "Switch to no-notch Mac" : "Switch to notch Mac"}
      </button>
    </div>
  );
}
