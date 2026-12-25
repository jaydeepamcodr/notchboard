import { useEffect, useState } from "react";
import { motion } from "motion/react";
import * as api from "../../lib/api";
import type { Item } from "../../lib/types";
import { PasteIn } from "../../components/icons";

interface Props {
  /** The card the user tried to paste; it is on the clipboard already. */
  item: Item | null;
  onPaste: (item: Item) => void;
  onClose: () => void;
}

export default function PastePermission({ item, onPaste, onClose }: Props) {
  const [asked, setAsked] = useState(false);
  const [granted, setGranted] = useState(false);

  useEffect(() => {
    if (granted) return;
    const t = window.setInterval(() => {
      void api.checkPermissions().then((p) => {
        if (!p.accessibility) return;
        setGranted(true);
        // Come back in front of System Settings, so Paste goes to the app used before.
        void api.shelfOpen();
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [granted]);

  const copied = item ? "Your card is copied, so ⌘V works too." : "Until then, press ⌘V yourself.";
  return (
    <motion.div
      role="dialog"
      aria-label="Allow pasting"
      className="absolute inset-2 z-40 flex items-center gap-5 rounded-[18px] bg-(--popover) px-8 text-ink"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
    >
      <PasteIn className="size-12 shrink-0 text-[var(--accent)]" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2 className="m-0 text-[15px] leading-5 font-semibold">{granted ? "Pasting is on" : "Let Notchboard paste for you"}</h2>
        <p className="m-0 text-[12px] leading-[17px] text-ink/75">
          {granted
            ? "From now on, Paste puts a card straight into the app you were using."
            : asked
              ? "In System Settings, switch on Notchboard under Accessibility. Already on? Switch it off and on again."
              : `macOS needs your OK once, under Accessibility. ${copied}`}
        </p>
        <div className="mt-1.5 flex gap-1.5">
          {granted ? (
            <button className="btn btn-primary" onClick={() => (item ? onPaste(item) : onClose())}>
              {item ? "Paste now" : "Done"}
            </button>
          ) : (
            <button
              className="btn btn-primary"
              onClick={() => {
                setAsked(true);
                void api.requestAccessibility();
              }}
            >
              Open System Settings
            </button>
          )}
          {(!granted || item) && (
            <button className="btn" onClick={onClose}>
              {granted ? "Close" : "Not now"}
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}
