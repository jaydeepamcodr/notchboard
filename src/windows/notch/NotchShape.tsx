import { AnimatePresence, motion, useReducedMotion, type Transition } from "motion/react";
import type { Geometry, Settings } from "../../lib/types";
import { Pause } from "../../components/icons";
import ConfirmView from "./ConfirmView";
import type { ShelfOpen, Shown } from "./NotchApp";
import Shelf from "./Shelf";

const CONFIRM_W = 360;
const CONFIRM_ROW_H = 36;
const SHELF_W = 600;
const SHELF_H = 280;
const IDLE_RADIUS = 10;
const OPEN_RADIUS = 18;
const SHELF_RADIUS = 22;

interface Props {
  geometry: Geometry;
  settings: Settings;
  pro: boolean;
  shown: Shown | null;
  shelf: ShelfOpen | null;
  badge: number;
}

function background(s: Settings, notchH: number): string {
  const top = Math.max(notchH, 1);
  if (s.notch.theme === "glass") return `linear-gradient(#000 ${top}px, rgba(22,22,26,0.86) ${top + 30}px)`;
  if (s.notch.theme === "color")
    return `linear-gradient(#000 ${top}px, color-mix(in srgb, ${s.notch.accentColor} 28%, #0b0b0d) 100%)`;
  return "#000";
}

export default function NotchShape({ geometry: g, settings: s, pro, shown, shelf, badge }: Props) {
  const reduceMotion = useReducedMotion();
  const confirming = shown !== null && !shelf && s.confirm.enabled;
  const topPad = g.hasNotch ? g.notchH : 6;

  let width = g.notchW;
  let height = g.notchH;
  let radius = IDLE_RADIUS;
  if (shelf) {
    width = SHELF_W;
    height = topPad + SHELF_H;
    radius = SHELF_RADIUS;
  } else if (confirming) {
    width = Math.max(CONFIRM_W, g.notchW + 40);
    height = g.notchH + CONFIRM_ROW_H;
    radius = OPEN_RADIUS;
  }
  const centre = g.notchX + g.notchW / 2;
  const left = centre - width / 2;
  const visible = g.hasNotch || confirming || shelf !== null;

  const transition: Transition =
    reduceMotion || s.notch.animation === "fade"
      ? { duration: 0.18, ease: "easeOut" }
      : s.notch.animation === "minimal"
        ? { duration: 0.1 }
        : { type: "spring", stiffness: 420, damping: 32 };

  const idle = !shelf && !confirming;
  return (
    <>
      <motion.div
        className="absolute top-0 overflow-hidden text-white shadow-[0_10px_40px_rgba(0,0,0,0.35)]"
        initial={false}
        animate={{
          width,
          height,
          left,
          opacity: visible ? 1 : 0,
          borderBottomLeftRadius: radius,
          borderBottomRightRadius: radius,
        }}
        style={{ background: background(s, g.notchH), boxShadow: idle ? "none" : undefined }}
        transition={transition}
      >
        <AnimatePresence mode="wait">
          {confirming && shown && (
            <ConfirmView key={shown.id} payload={shown} top={g.notchH} height={CONFIRM_ROW_H} settings={s} />
          )}
        </AnimatePresence>
        {shelf && (
          <motion.div
            className="absolute inset-x-0 bottom-0"
            style={{ top: topPad }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, delay: 0.05 }}
          >
            <Shelf settings={s} pro={pro} via={shelf.via} openCount={shelf.count} toast={shown} />
          </motion.div>
        )}
      </motion.div>

      {idle && g.hasNotch && s.state.paused && (
        <div className="absolute flex items-center text-white/45" style={{ left: centre + g.notchW / 2 + 6, top: 0, height: g.notchH }}>
          <Pause className="size-2.5" />
        </div>
      )}
      {idle && badge > 0 && (
        <div
          className="absolute flex items-center"
          style={{ left: g.hasNotch ? centre - g.notchW / 2 - 28 : centre - 11, top: g.hasNotch ? 0 : 2, height: g.hasNotch ? g.notchH : 18 }}
        >
          <span
            className="min-w-[18px] rounded-full px-1.5 text-center text-[10px] leading-4 font-semibold text-white"
            style={{ background: s.notch.accentColor }}
          >
            {badge > 99 ? "99+" : badge}
          </span>
        </div>
      )}
    </>
  );
}
