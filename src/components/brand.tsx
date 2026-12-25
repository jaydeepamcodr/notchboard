import type { CSSProperties, SVGProps } from "react";
import { motion } from "motion/react";

/** The default accent. It follows the mode: marigold thread on dark, denim indigo on light. */
export const BRAND = "#FFB224";

export function onColor(hex: string): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#1c1403" : "#fff";
}

export function accentStyle(hex: string): CSSProperties {
  const brand = hex.toUpperCase() === BRAND;
  return {
    ["--accent" as string]: brand ? "var(--color-brand)" : hex,
    ["--on-accent" as string]: brand ? "var(--color-on-brand)" : onColor(hex),
  };
}

export const POCKET = "M3.5 4h4.6v1.4c0 1 .8 1.8 1.8 1.8h4.2c1 0 1.8-.8 1.8-1.8V4h4.6v11.2c0 1-.5 1.9-1.4 2.4L12 21.6l-7.1-4c-.9-.5-1.4-1.4-1.4-2.4V4Z";
const SEAM = "M5.7 9.6h12.6M5.7 12v2.9c0 .5.3.9.7 1.2l5.6 3.1 5.6-3.1c.4-.3.7-.7.7-1.2V12";

/** Patch pocket with a notch cut out of its top edge. */
export function Logo({ outline, ...p }: SVGProps<SVGSVGElement> & { outline?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden {...p}>
      {outline ? (
        <path d={POCKET} fill="none" stroke="currentColor" strokeWidth="0.7" strokeDasharray="1.6 1.2" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <>
          <path d={POCKET} fill="var(--color-brand)" stroke="var(--color-brand)" strokeWidth="0.9" strokeLinejoin="round" />
          <path d={SEAM} fill="none" stroke="var(--color-on-brand)" strokeWidth="1" strokeDasharray="1.9 1.4" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

/** A line of topstitching. `sew` draws it in; `unpick` removes it over that many seconds. */
export function Stitch({ className = "", sew, unpick }: { className?: string; sew?: boolean; unpick?: number }) {
  return (
    <motion.span
      className={`pointer-events-none block h-[2px] overflow-hidden ${className}`}
      initial={sew ? { clipPath: "inset(0 100% 0 0)" } : unpick ? { clipPath: "inset(0 0% 0 0)" } : false}
      animate={unpick ? { clipPath: "inset(0 100% 0 0)" } : { clipPath: "inset(0 0% 0 0)" }}
      transition={unpick ? { duration: unpick, ease: "linear" } : { duration: 0.55, ease: [0.3, 0, 0.2, 1], delay: 0.08 }}
    >
      <span className="stitch block h-full w-full" />
    </motion.span>
  );
}
