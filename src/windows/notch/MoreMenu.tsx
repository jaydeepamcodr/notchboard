import type { ReactNode } from "react";

export interface MoreEntry {
  label: string;
  hint?: string;
  icon: ReactNode;
  on?: boolean;
  pro?: boolean;
  keys?: string;
  run: () => void;
}

export default function MoreMenu({ entries, onClose }: { entries: MoreEntry[]; onClose: () => void }) {
  return (
    <div role="menu" className="absolute top-full right-0 z-40 mt-1 w-[260px] rounded-lg border border-ink/10 bg-(--popover) p-1 text-ink shadow-2xl">
      {entries.map((e) => (
        <button
          key={e.label}
          role="menuitem"
          className="group/entry flex w-full items-start gap-2 rounded-[5px] px-2 py-1.5 text-left hover:bg-ink/10"
          onClick={() => {
            onClose();
            e.run();
          }}
        >
          <span className={`mt-px shrink-0 ${e.on ? "text-[var(--accent)]" : "text-ink/70"}`}>{e.icon}</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center text-[12px] leading-4 font-semibold">
              {e.label}
              {e.pro && <span className="ml-1.5 rounded bg-[var(--accent)] px-1 text-[9px] leading-[13px] text-[var(--on-accent)]">PRO</span>}
              {e.keys && <span className="ml-auto pl-3 font-normal text-ink/55">{e.keys}</span>}
            </span>
            {e.hint && <span className="block text-[11px] leading-[15px] text-ink/70">{e.hint}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
