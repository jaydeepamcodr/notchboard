import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react";
import { motion } from "motion/react";
import * as api from "../../lib/api";
import { onConfirm, onItemsChanged, subscribeAll } from "../../lib/events";
import type { ConfirmPayload, Filter, Item } from "../../lib/types";
import { BRAND, onColor } from "../../components/brand";
import { CheckCircle } from "../../components/icons";

/** Every pocket has its own cut, so it is known by its shape. "patch" is the logo, with the notch in its top edge. */
type Cut = "patch" | "jeans" | "window" | "pen" | "flap" | "tab" | "box" | "button" | "dots";
const CUTS: Record<string, Cut> = { all: "patch", link: "jeans", image: "window", notes: "pen", replies: "flap", file: "tab", code: "box", pinned: "button", color: "dots", pin: "button", toNote: "pen", toTask: "pen", toReply: "flap" };
const cutOf = (key: string): Cut => CUTS[key] ?? (key.startsWith("c:") ? "box" : "patch");
const POINT = "v24c0 3.6-1.4 6-4.2 6.8L52 38c-1.3.4-2.7.4-4 0L4.2 32.8C1.4 32 0 29.6 0 26V2";
const ROUND = "v25c0 6-3.6 9.5-9 9.5H9c-5.4 0-9-3.5-9-9.5V2";
const SHAPES: Record<Cut, { body: string; seam: string }> = {
  patch: { body: `M0 2C0 .9.6 0 1.6 0H34c2 0 2.6 5.5 5.5 5.5h21C63.4 5.5 64 0 66 0h32.4c1 0 1.6.9 1.6 2${POINT}Z`, seam: "M3 9h94" },
  jeans: { body: `M0 1C0 0 1 0 2 .4 16 9.5 84 9.5 98 .4c1-.4 2-.4 2 .6${ROUND}Z`, seam: "M3 4.5C20 13 80 13 97 4.5" },
  window: { body: `M0 2C0 .9.6 0 1.6 0h96.8C99.4 0 100 .9 100 2${ROUND}Z`, seam: "" },
  pen: { body: `M0 2C0 .9.6 0 1.6 0h96.8C99.4 0 100 .9 100 2${POINT}Z`, seam: "M3 4h75M82 2v31" },
  tab: { body: "M0 6C0 4.9.6 4 1.6 4H18c3 0 3-4 6-4h18c3 0 3 4 6 4h50.4c1 0 1.6.9 1.6 2v21c0 6-3.6 9.5-9 9.5H9c-5.4 0-9-3.5-9-9.5V6Z", seam: "M3 8.5h94" },
  box: { body: `M0 2C0 .9.6 0 1.6 0h96.8C99.4 0 100 .9 100 2${ROUND}Z`, seam: "M4 4h92v22c0 5-3 7.5-7 7.5H11c-4 0-7-2.5-7-7.5V4" },
  button: { body: `M0 2C0 .9.6 0 1.6 0h96.8C99.4 0 100 .9 100 2${ROUND}Z`, seam: "M3 9.5h94" },
  dots: { body: `M0 2C0 .9.6 0 1.6 0h96.8C99.4 0 100 .9 100 2${ROUND}Z`, seam: "M3 4h94" },
  flap: { body: `M0 2C0 .9.6 0 1.6 0h96.8C99.4 0 100 .9 100 2${ROUND}Z`, seam: "" },
};

export interface Pocket {
  key: string;
  label: string;
  icon: ReactNode;
  count?: number;
  on: boolean;
  go: () => void;
}

export interface Target {
  key: string;
  label: string;
  icon: ReactNode;
}

const pocketFor = (kind: string) => (kind === "note" || kind === "task" ? "notes" : kind);

export function openStyle(accent: string): CSSProperties {
  const brand = accent.toUpperCase() === BRAND;
  return { ["--open" as string]: accent, ["--on-open" as string]: brand ? "#1c1403" : onColor(accent) };
}

interface Props {
  pockets: Pocket[];
  targets: Target[] | null;
  over: string | null;
  caught: string | null;
  animated: boolean;
  accent: string;
  onUse: (item: Item, e: ReactMouseEvent) => void;
  /** Shown in place of the real cards, on the welcome page. */
  samples?: Record<string, Item[]>;
  onPeek?: () => void;
  /** Where on the screen a note was just written: it falls from there. */
  noteFrom?: RefObject<{ x: number; y: number } | null>;
  /** The keyboard goes back to the cards. */
  onLeave: () => void;
}

export default function Pockets({ pockets, targets, over, caught, animated, accent, onUse, samples, onPeek, noteFrom, onLeave }: Props) {
  const [loaded, setLoaded] = useState<Record<string, Item[]>>({});
  const inside = samples ?? loaded;
  const [falling, setFalling] = useState<{ id: number; key: string; x: number; from: { x: number; y: number }; copy: ConfirmPayload } | null>(null);
  const [gulp, setGulp] = useState<string | null>(null);
  const row = useRef<HTMLElement>(null);

  const keys = pockets.map((p) => p.key).join();
  useEffect(() => {
    if (samples) return;
    let live = true;
    const top = (k: string) => api.getItems({ limit: 3, offset: 0, ...(k.startsWith("c:") ? { filter: "all", collectionId: k.slice(2) } : { filter: k as Filter }) });
    const load = () => Promise.all(keys.split(",").map(async (k) => [k, await top(k)] as const)).then((all) => live && setLoaded(Object.fromEntries(all)));
    void load();
    const off = subscribeAll([onItemsChanged(() => void load())]);
    return () => {
      live = false;
      off();
    };
  }, [keys, samples]);

  // A new copy falls from the notch into its pocket.
  useEffect(() => {
    if (!animated) return;
    return subscribeAll([
      onConfirm((copy) => {
        if (["sensitive", "cleared", "warning"].includes(copy.kind)) return;
        const find = (key: string) => row.current?.querySelector<HTMLElement>(`[data-key="${key}"]`);
        const el = find(pocketFor(copy.kind)) ?? find("all");
        if (!el || !row.current) return;
        const written = noteFrom?.current;
        if (noteFrom) noteFrom.current = null;
        const box = row.current.getBoundingClientRect();
        const from = written && pocketFor(copy.kind) === "notes" ? { x: written.x - box.x + 32, y: written.y - box.y } : { x: row.current.offsetWidth / 2, y: -230 };
        setFalling({ id: Date.now(), key: el.dataset.key!, x: el.offsetLeft + el.offsetWidth / 2, from, copy });
      }),
    ]);
  }, [animated, noteFrom]);

  useEffect(() => {
    if (!gulp) return;
    const t = window.setTimeout(() => setGulp(null), 450);
    return () => window.clearTimeout(t);
  }, [gulp]);

  const open = openStyle(accent);

  function onKeyDown(e: ReactKeyboardEvent) {
    if (e.metaKey) return;
    const pocket = (e.target as HTMLElement).closest<HTMLElement>("[data-key]");
    const card = (e.target as HTMLElement).closest<HTMLElement>("[data-card]");
    if (!pocket || !row.current) return;
    const name = pocket.querySelector<HTMLElement>("[data-name]");
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const all = card
        ? [...pocket.querySelectorAll<HTMLElement>("[data-card]")].sort((a, b) => Number(a.dataset.card) - Number(b.dataset.card))
        : [...row.current.querySelectorAll<HTMLElement>("[data-name]")];
      all[all.indexOf(card ?? name!) + (e.key === "ArrowRight" ? 1 : -1)]?.focus();
    } else if (e.key === "ArrowUp") {
      const first = pocket.querySelector<HTMLElement>("[data-card]");
      if (!card && first && !name?.hasAttribute("aria-current")) first.focus();
      else onLeave();
    } else if (e.key === "ArrowDown") name?.focus();
    else if (e.key === "Tab") onLeave();
    else if (e.key === "Enter" || e.key === " ") return e.stopPropagation();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  if (targets) {
    return (
      <div className="relative z-10 flex h-[44px] shrink-0 items-end gap-2" style={open}>
        {targets.map((t, i) => (
          <motion.div
            key={t.key}
            data-pocket={t.key}
            className="relative h-[38px] min-w-0 flex-1"
            initial={animated ? { y: 24, opacity: 0 } : false}
            animate={caught === t.key ? { y: [-5, 5, 0], scale: [1.05, 1.1, 1], opacity: 1 } : { y: over === t.key ? -5 : 0, opacity: caught ? 0.4 : 1, scale: over === t.key ? 1.05 : 1 }}
            transition={caught ? { duration: 0.32 } : { type: "spring", stiffness: 520, damping: 30, delay: over ? 0 : i * 0.03 }}
          >
            <Front name={t.key} on={over === t.key} open={over === t.key} icon={caught === t.key ? <CheckCircle className="size-3.5" /> : t.icon} label={t.label} />
          </motion.div>
        ))}
      </div>
    );
  }

  return (
    <nav ref={row} aria-label="Show" className="relative z-10 flex h-[44px] shrink-0 items-end gap-2" style={open} onKeyDown={onKeyDown}>
      {pockets.map((p, i) => (
        <OnePocket key={p.key} pocket={p} cards={inside[p.key] ?? []} lean={i === 0 ? 1 : i === pockets.length - 1 ? -1 : 0} gulp={gulp === p.key} animated={animated} onUse={onUse} onPeek={onPeek} />
      ))}
      {falling && (
        <motion.span
          key={falling.id}
          aria-hidden
          className={`pointer-events-none absolute top-0 left-0 z-[5] h-[44px] w-[64px] overflow-hidden rounded-[6px] px-1.5 py-1 text-[10px] leading-3 font-semibold shadow-[0_6px_18px_rgba(0,0,0,0.4)] ${falling.copy.kind === "note" || falling.copy.kind === "task" ? "bg-[#ffc54d] text-[#2a1d00]" : "bg-white text-[#12131c]"}`}
          style={falling.copy.hex ? { background: falling.copy.hex } : undefined}
          initial={{ x: falling.from.x - 32, y: falling.from.y, rotate: 0, scale: 1 }}
          animate={{ x: [falling.from.x - 32, falling.x - 32, falling.x - 32], y: [falling.from.y, -62, 8], rotate: [0, -14, 0], scale: [1, 1, 0.7] }}
          transition={{ duration: 0.62, times: [0, 0.62, 1], ease: ["easeOut", "easeIn"] }}
          onAnimationComplete={() => {
            setGulp(falling.key);
            setFalling(null);
          }}
        >
          <span className="line-clamp-3 break-all">{falling.copy.preview ?? falling.copy.label}</span>
        </motion.span>
      )}
    </nav>
  );
}

function OnePocket({ pocket: p, cards, lean, gulp, animated, onUse, onPeek }: { pocket: Pocket; cards: Item[]; lean: number; gulp: boolean; animated: boolean; onUse: Props["onUse"]; onPeek?: () => void }) {
  const [near, setNear] = useState(false);
  const [focused, setFocused] = useState(false);
  const up = (near || focused) && !p.on;
  // The newest card stands in the middle, on top.
  const place = cards.length === 1 ? [0] : cards.length === 2 ? [-0.5, 0.5] : [0, -1, 1];
  return (
    <motion.div
      data-key={p.key}
      className="group/pocket relative h-[38px] min-w-0 flex-1"
      style={{ zIndex: up ? 8 : undefined, transformOrigin: "50% 100%" }}
      animate={gulp ? { scaleY: [1, 0.8, 1.1, 1], scaleX: [1, 1.06, 0.97, 1] } : { scaleY: 1, scaleX: 1 }}
      transition={{ duration: 0.4 }}
      onHoverStart={() => {
        setNear(true);
        if (cards.length && !p.on) onPeek?.();
      }}
      onHoverEnd={() => setNear(false)}
      onFocus={(e) => setFocused(e.target.matches(":focus-visible"))}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
    >
      {cards.map((item, i) => (
        <Peek key={item.id} item={item} at={place[i]} front={i === 0} up={up} away={p.on} lean={cards.length > 2 ? lean : lean * 0.4} animated={animated} onUse={(e) => onUse(item, e)} />
      ))}
      <button data-name aria-label={p.label} aria-current={p.on || undefined} title={p.count ? `${p.label}: ${p.count}` : undefined} className="absolute inset-0 z-[6] rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--accent)]" onMouseDown={(e) => e.preventDefault()} onClick={p.go}>
        <Front name={p.key} on={p.on} open={near || focused || p.on} icon={p.icon} label={p.label} picture={p.key === "image" ? cards.find((c) => c.thumb && !c.sensitive)?.thumb : undefined} colors={p.key === "color" ? cards.flatMap((c) => (c.sensitive ? [] : c.meta.hex ?? [])) : undefined} />
      </button>
    </motion.div>
  );
}

/** The front of a pocket; it fills its parent. */
export function Front({ name, on, open, icon, label, picture, colors }: { name: string; on: boolean; open: boolean; icon: ReactNode; label: string; picture?: string; colors?: string[] }) {
  const cut = cutOf(name);
  const { body, seam } = SHAPES[cut];
  const seen = !!picture && !on;
  const thread = on ? "stroke-(--on-open) opacity-55" : "stroke-[#33418f] opacity-50 dark:stroke-[#ffb224] dark:opacity-65";
  const metal = `absolute rounded-full ${on ? "bg-(--on-open) opacity-70" : "bg-[#33418f]/70 dark:bg-[#ffb224]"}`;
  return (
    <span className={`absolute inset-0 flex justify-center transition-colors duration-200 ${on ? "text-(--on-open)" : seen ? "text-white" : "text-[#262f66] dark:text-[#dfe3ff]"}`}>
      {cut === "pen" && (
        <svg viewBox="0 0 8 34" aria-hidden className={`absolute top-0 right-[6%] h-[34px] w-2 motion-safe:transition-transform motion-safe:duration-300 ease-[cubic-bezier(0.3,1.6,0.6,1)] ${open ? "-translate-y-[13px]" : "-translate-y-[7px]"}`}>
          <path d="M1 3.5C1 1.5 2 1 4 1s3 .5 3 2.5V6H1Z" fill="#ff8f7a" />
          <path d="M1 6h6v2.5H1Z" fill="#c9ccd8" />
          <path d="M1 8.5h6V34H1Z" fill={on ? "#33418f" : "#ffb224"} />
          <path d="M3 8.5h2V34H3Z" fill="#fff" opacity=".25" />
        </svg>
      )}
      <svg viewBox="0 0 100 38.4" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
        <defs>
          <pattern id="twill" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
            <path d="M0 0v3" stroke="#fff" strokeWidth="1" />
          </pattern>
        </defs>
        <path d={body} className={`transition-colors duration-200 ${on ? "fill-(--open)" : "fill-[#ccd3f0] group-hover/pocket:fill-[#bcc5ea] dark:fill-[#262e5c] dark:group-hover/pocket:fill-[#323c78]"}`} />
        <path d={body} fill="url(#twill)" opacity={on ? 0.14 : 0.07} />
        {seam && <path d={seam} fill="none" className={thread} strokeWidth="1.2" strokeDasharray="5 3.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
      </svg>
      {cut === "button" && <span className={`${metal} top-[6.5px] left-1/2 size-[6px] -translate-x-1/2`} />}
      {cut === "dots" && !!colors?.length && (
        <span className="absolute inset-y-[9px] right-[6%] flex flex-col justify-center gap-[2px]">
          {colors.map((c, i) => (
            <span key={i} className="size-[6px] rounded-full ring-1 ring-white/50" style={{ background: c }} />
          ))}
        </span>
      )}
      {cut === "jeans" && (
        <>
          <span className={`${metal} top-[6px] left-[5px] size-[4px]`} />
          <span className={`${metal} top-[6px] right-[5px] size-[4px]`} />
        </>
      )}
      {seen && (
        <span className="absolute inset-[4px] overflow-hidden rounded-[5px] rounded-b-[8px] bg-cover bg-center" style={{ backgroundImage: `linear-gradient(rgba(18,19,40,.35),rgba(18,19,40,.6)), url("${picture}")` }}>
          <span className="absolute -top-2 left-[18%] h-14 w-3 rotate-[24deg] bg-white/20 motion-safe:transition-transform motion-safe:duration-500 group-hover/pocket:translate-x-12" />
        </span>
      )}
      {cut === "flap" && (
        <span
          className={`absolute inset-x-0 top-0 h-[12px] origin-top rounded-b-[7px] shadow-[0_1px_2px_rgba(0,0,0,0.25)] motion-safe:transition-transform motion-safe:duration-300 ease-[cubic-bezier(0.3,1.4,0.6,1)] ${
            on ? "bg-[color-mix(in_srgb,var(--open)_91%,black)]" : "bg-[#b4bee8] dark:bg-[#39458a]"
          } ${open && !on ? "[transform:perspective(120px)_rotateX(150deg)]" : ""}`}
        >
          <span className={`${metal} top-[4px] left-1/2 size-[5px] -translate-x-1/2`} />
        </span>
      )}
      <span className={`relative flex min-w-0 items-center gap-1.5 px-1 text-[12px] leading-4 font-semibold ${cut === "flap" || cut === "button" ? "h-[36px] pt-[11px]" : cut === "window" ? "h-[37px]" : "h-[36px] pt-[7px]"} ${cut === "pen" ? "pr-[18%]" : cut === "dots" && colors?.length ? "pr-[14%]" : ""}`}>
        <span className="shrink-0">{icon}</span>
        <span className="truncate">{label}</span>
      </span>
    </span>
  );
}

function Peek({ item, at, front, up, away, lean, animated, onUse }: { item: Item; at: number; front: boolean; up: boolean; away: boolean; lean: number; animated: boolean; onUse: (e: ReactMouseEvent) => void }) {
  const picture = !item.sensitive && item.thumb;
  const text = item.meta.title ?? item.meta.domain ?? item.files[0]?.name ?? item.preview;
  return (
    <motion.button
      data-card={at}
      tabIndex={-1}
      aria-hidden={!up}
      title="Click to paste"
      className={`absolute top-0 left-1/2 -ml-[37px] flex h-[58px] w-[74px] items-start overflow-hidden rounded-[7px] pt-1.5 pr-1.5 text-left text-[10px] leading-[12px] font-semibold shadow-[0_2px_8px_rgba(0,0,0,0.35)] outline-2 outline-transparent hover:outline-[#ffb224] focus-visible:outline-[#ffb224] ${at > 0 ? "pl-[17px]" : "pl-1.5"} ${up ? "" : "pointer-events-none"} ${
        item.kind === "note" ? "bg-[#ffc54d] text-[#2a1d00]" : item.kind === "code" ? "bg-[#33418f] text-white" : "bg-white text-[#12131c]"
      }`}
      style={{
        zIndex: front ? 3 : 2,
        transformOrigin: "50% 0%",
        ...(picture ? { backgroundImage: `url("${picture}")`, backgroundSize: "cover" } : item.meta.hex && !item.sensitive ? { background: item.meta.hex } : {}),
      }}
      initial={false}
      animate={
        up
          ? { x: at * 62 + lean * 38, y: -50 + Math.abs(at) * 5, rotate: at * 7, scale: 1 }
          : { x: at * 16, y: away ? 2 : -4 + Math.abs(at) * 2, rotate: 0, scale: 0.56 }
      }
      whileHover={up ? { y: -58, rotate: 0 } : undefined}
      transition={animated ? { type: "spring", stiffness: 460, damping: 25, delay: up ? Math.abs(at) * 0.03 : 0 } : { duration: 0 }}
      onClick={onUse}
    >
      {picture ? null : item.sensitive ? <span className="block h-2 w-3/4 rounded-sm bg-black/25" /> : <span className={`line-clamp-3 transition-opacity duration-150 [overflow-wrap:anywhere] ${up ? "" : "opacity-0"}`}>{text}</span>}
    </motion.button>
  );
}
