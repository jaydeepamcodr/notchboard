import { AnimatePresence, motion, useReducedMotion, type Transition } from "motion/react";
import type { Geometry, Reminder, Settings } from "../../lib/types";
import { Pause } from "../../components/icons";
import { onColor } from "../../components/brand";
import ConfirmView from "./ConfirmView";
import type { ShelfOpen, Shown } from "./NotchApp";
import LockScreen from "./LockScreen";
import ReminderView, { REMINDER_H, REMINDER_W } from "./ReminderView";
import Shelf from "./Shelf";

const CONFIRM_W = 360;
const CONFIRM_ROW_H = 36;
const SHELF_W = 600;
const SHELF_H = 280;
const IDLE_RADIUS = 10;
const OPEN_RADIUS = 18;
const SHELF_RADIUS = 26;
const EAR = 10;
const SHEET_RADIUS = 14;

interface Props {
  geometry: Geometry;
  settings: Settings;
  pro: boolean;
  dark: boolean;
  shown: Shown | null;
  shelf: ShelfOpen | null;
  locked: boolean;
  /** The lock is coming undone. */
  unlocking: boolean;
  /** Just unlocked: the cards rise out of the pocket. */
  rise: boolean;
  reminder: Reminder | null;
  badge: number;
}

function background(s: Settings, notchH: number): string {
  const top = Math.max(notchH, 1);
  if (s.notch.theme === "glass") return `linear-gradient(#000 ${top}px, rgba(22,22,26,0.86) ${top + 30}px)`;
  if (s.notch.theme === "color")
    return `linear-gradient(#000 ${top}px, color-mix(in srgb, ${s.notch.accentColor} 28%, #0b0b0d) 100%)`;
  return `linear-gradient(#000 ${top}px, #0f1017 ${top + 26}px)`;
}

function lightBackground(s: Settings, top: number): string {
  const sheet =
    s.notch.theme === "glass"
      ? "rgba(240,240,244,0.88)"
      : s.notch.theme === "color"
        ? `color-mix(in srgb, ${s.notch.accentColor} 18%, #f2f2f5)`
        : "#e7e8f0";
  return `linear-gradient(#000 ${top}px, ${sheet} ${top}px)`;
}

/** Rounds the top of the light panel where it meets the black strip beside the notch. */
function SheetCorner({ side }: { side: "left" | "right" }) {
  return (
    <span
      className="absolute top-0"
      style={{
        [side]: 0,
        width: SHEET_RADIUS,
        height: SHEET_RADIUS,
        background: `radial-gradient(circle at ${side === "left" ? "100%" : "0"} 100%, transparent ${SHEET_RADIUS - 0.5}px, #000 ${SHEET_RADIUS}px)`,
      }}
    />
  );
}

/** Concave corner that lets the open panel flow out of the screen edge. */
function Ear({ side, show }: { side: "left" | "right"; show: boolean }) {
  return (
    <span
      className="absolute top-0 transition-opacity duration-150"
      style={{
        [side]: -EAR + 0.5,
        width: EAR,
        height: EAR,
        opacity: show ? 1 : 0,
        background: `radial-gradient(circle at ${side === "left" ? "0" : "100%"} 100%, transparent ${EAR - 0.5}px, #000 ${EAR}px)`,
      }}
    />
  );
}

export default function NotchShape({ geometry: g, settings: s, pro, dark, shown, shelf, locked, unlocking, rise, reminder, badge }: Props) {
  const reduceMotion = useReducedMotion();
  const reminding = reminder !== null && !shelf;
  const confirming = shown !== null && !shelf && !reminding && s.confirm.enabled;
  const topPad = g.hasNotch ? g.notchH : 6;

  let width = g.notchW;
  let height = g.notchH;
  let radius = IDLE_RADIUS;
  if (shelf) {
    width = SHELF_W;
    height = topPad + SHELF_H;
    radius = SHELF_RADIUS;
  } else if (reminding) {
    width = REMINDER_W;
    height = g.notchH + REMINDER_H;
    radius = SHELF_RADIUS;
  } else if (confirming) {
    width = Math.max(CONFIRM_W, g.notchW + 40);
    height = g.notchH + CONFIRM_ROW_H;
    radius = OPEN_RADIUS;
  }
  const centre = g.notchX + g.notchW / 2;
  const left = centre - width / 2;
  const visible = g.hasNotch || confirming || reminding || shelf !== null;

  const transition: Transition =
    reduceMotion || s.notch.animation === "fade"
      ? { duration: 0.18, ease: "easeOut" }
      : s.notch.animation === "minimal"
        ? { duration: 0.1 }
        : { type: "spring", stiffness: 420, damping: 32 };

  const idle = !shelf && !confirming && !reminding;
  const light = !dark && shelf !== null;
  return (
    <>
      <motion.div
        className="absolute top-0 text-white"
        initial={false}
        animate={{ width, height, left, opacity: visible ? 1 : 0 }}
        transition={transition}
      >
        <Ear side="left" show={!idle && g.hasNotch} />
        <Ear side="right" show={!idle && g.hasNotch} />
        <motion.div
          className="absolute inset-0 overflow-hidden"
          initial={false}
          animate={{ borderBottomLeftRadius: radius, borderBottomRightRadius: radius }}
          style={{
            background: idle ? "#000" : light ? lightBackground(s, g.hasNotch ? g.notchH : 0) : background(s, g.notchH),
            boxShadow: idle ? "none" : `0 1px 7px rgba(0,0,0,0.4), inset 0 -0.5px 0 ${light ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.16)"}`,
          }}
          transition={transition}
        >
          <AnimatePresence mode="wait">
            {reminding && <ReminderView key={reminder.id} reminder={reminder} top={g.notchH} settings={s} />}
            {confirming && shown && (
              <ConfirmView key={shown.id} payload={shown} top={g.notchH} height={CONFIRM_ROW_H} settings={s} />
            )}
          </AnimatePresence>
          {shelf && (
            <motion.div
              className="absolute inset-x-0 bottom-0 text-ink"
              style={{ top: topPad }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.14, delay: 0.05 }}
            >
              {light && g.hasNotch && (
                <>
                  <SheetCorner side="left" />
                  <SheetCorner side="right" />
                </>
              )}
              {locked || unlocking ? (
                <LockScreen settings={s} ask={shelf.ask && shelf.via !== "hover" && shelf.via !== "drop"} openCount={shelf.count} opened={!locked} />
              ) : (
                <Shelf settings={s} pro={pro} strip={g.hasNotch ? g.notchH : 0} via={shelf.via} pocket={shelf.pocket} app={shelf.app} openCount={shelf.count} toast={shown} rise={rise} />
              )}
            </motion.div>
          )}
        </motion.div>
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
            className="min-w-[18px] rounded-full px-1.5 text-center text-[10px] leading-4 font-semibold"
            style={{ background: s.notch.accentColor, color: onColor(s.notch.accentColor) }}
          >
            {badge > 99 ? "99+" : badge}
          </span>
        </div>
      )}
    </>
  );
}
