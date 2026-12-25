import { useMemo, useState, type MouseEvent as ReactMouseEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { Item } from "../../lib/types";
import { BRAND } from "../../components/brand";
import { Bubble, CheckCircle, Grid, LinkLine, Pencil, Picture, PinLine, TaskCheck } from "../../components/icons";
import Pockets, { type Target } from "../notch/Pockets";

let n = 0;
const card = (kind: Item["kind"], preview: string, extra: Partial<Item> = {}): Item => ({
  id: `demo${++n}`, kind, preview, snippet: preview, meta: {}, files: [], createdAt: 0, lastUsedAt: 0, useCount: 0, pinned: false, sensitive: false, done: false, tags: [], ...extra,
});
const PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='120' height='80'><defs><linearGradient id='g' x2='1' y2='1'><stop stop-color='#ff7a59'/><stop offset='1' stop-color='#7a5cff'/></linearGradient></defs><rect width='120' height='80' fill='url(#g)'/></svg>")}`;
const LINKS = [card("link", "github.com"), card("link", "apple.com"), card("link", "maps.app")];
const IMAGES = [card("image", "Photo", { thumb: PICTURE }), card("color", "#FF5733", { meta: { hex: "#FF5733" } })];
const NOTES = [card("note", "Call the bank"), card("note", "Gift ideas")];
const REPLIES = [card("reply", "My address"), card("reply", "Thank you!")];
const SAMPLES = { all: [LINKS[0], NOTES[0], IMAGES[0]], link: LINKS, image: IMAGES, notes: NOTES, replies: REPLIES };
const TARGETS: Target[] = [
  { key: "pin", label: "Pin it", icon: <PinLine className="size-3.5" /> },
  { key: "toNote", label: "Note", icon: <Pencil className="size-3.5" /> },
  { key: "toTask", label: "Task", icon: <TaskCheck className="size-3.5" /> },
  { key: "toReply", label: "Reply", icon: <Bubble className="size-3.5" /> },
];
const PLACES = [
  { key: "all", label: "All", icon: <Grid className="size-3.5" /> },
  { key: "link", label: "Links", icon: <LinkLine className="size-3.5" /> },
  { key: "image", label: "Images", icon: <Picture className="size-3.5" /> },
  { key: "notes", label: "Notes", icon: <Pencil className="size-3.5" /> },
  { key: "replies", label: "Replies", icon: <Bubble className="size-3.5" /> },
];

/** Both moves on a small shelf that behaves like the real one. */
export default function PocketsStep() {
  const animated = !useReducedMotion();
  const [peeked, setPeeked] = useState(false);
  const [dropped, setDropped] = useState<string | null>(null);
  const [place, setPlace] = useState("all");
  const [held, setHeld] = useState<{ dx: number; dy: number; over: string | null; caught?: boolean } | null>(null);
  const pockets = useMemo(() => PLACES.map((p) => ({ ...p, on: p.key === place, go: () => setPlace(p.key) })), [place]);

  function grab(e: ReactMouseEvent) {
    e.preventDefault();
    const at = (m: MouseEvent) => ({
      dx: m.clientX - e.clientX,
      dy: m.clientY - e.clientY,
      over: document.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>("[data-pocket]")?.dataset.pocket ?? null,
    });
    const move = (m: MouseEvent) => setHeld(at(m));
    const up = (m: MouseEvent) => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      const end = at(m);
      if (!end.over) return setHeld(null);
      setHeld({ ...end, caught: true });
      setDropped(end.over);
      window.setTimeout(() => setHeld(null), animated ? 380 : 0);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }

  const done = { pin: "Pinned. It stays at the front.", toNote: "Saved as a note.", toTask: "Saved as a task.", toReply: "Saved as a reply." }[dropped ?? ""];

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="text-center">
        <h2 className="text-[20px] font-semibold">Everything has its pocket</h2>
        <p className="mt-1 text-[13px] text-black/60 dark:text-white/60">Try both here. The real ones are in your notch.</p>
      </div>
      <div className="relative w-full rounded-[22px] bg-[#e7e8f1] px-4 pt-4 pb-3 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)] dark:bg-[#101118]">
        <div className="mb-3 flex h-[104px] gap-2">
          <motion.div
            className={`relative flex w-[130px] cursor-grab flex-col rounded-[10px] bg-white p-2.5 text-[13px] leading-[17px] font-semibold text-[#12131c] shadow-[0_2px_8px_rgba(0,0,0,0.18)] outline-2 outline-offset-2 active:cursor-grabbing ${held ? "pointer-events-none z-20" : ""} ${dropped ? "outline-transparent" : "outline-[#ffb224] outline-dashed"}`}
            animate={held?.caught ? { x: held.dx, y: held.dy + 20, scale: 0.15, opacity: 0 } : held ? { x: held.dx, y: held.dy, scale: held.over ? 0.6 : 0.85, rotate: -5, opacity: 1 } : { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }}
            transition={held && !held.caught ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 30 }}
            onMouseDown={grab}
          >
            See you at 6 at the station
            <span className="mt-auto text-[10px] font-normal opacity-65">Drag me down</span>
          </motion.div>
          <span className="w-[130px] rounded-[10px] bg-black/[0.05] dark:bg-white/[0.05]" />
          <span className="w-[130px] rounded-[10px] bg-black/[0.05] dark:bg-white/[0.05]" />
          <span className="min-w-0 flex-1 rounded-[10px] bg-black/[0.05] dark:bg-white/[0.05]" />
        </div>
        <Pockets
          pockets={pockets}
          targets={held ? TARGETS : null}
          over={held?.over ?? null}
          caught={held?.caught ? held.over : null}
          animated={animated}
          accent={BRAND}
          samples={SAMPLES}
          onPeek={() => setPeeked(true)}
          onUse={() => setPeeked(true)}
          onLeave={() => {}}
        />
      </div>
      <div className="flex w-full flex-col gap-1.5">
        <Try done={peeked} text="Rest your pointer on a pocket" after="A click on a card pastes it, without opening the pocket." />
        <Try done={dropped !== null} text="Drag the card onto a pocket" after={`${done ?? ""} You can also drag cards out, into any app.`} />
      </div>
    </div>
  );
}

function Try({ done, text, after }: { done: boolean; text: string; after: string }) {
  return (
    <div className="flex items-center gap-2 text-[13px]" aria-live="polite">
      <span className={`flex size-4 shrink-0 items-center justify-center ${done ? "text-green-600" : "rounded-full border-[1.5px] border-black/25 dark:border-white/30"}`}>{done && <CheckCircle className="size-4" />}</span>
      <span>{done ? after : text}</span>
    </div>
  );
}
