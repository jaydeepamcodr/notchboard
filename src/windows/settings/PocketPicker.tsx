import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { Reorder } from "motion/react";
import * as api from "../../lib/api";
import { onCollectionsChanged, subscribeAll } from "../../lib/events";
import type { Collection } from "../../lib/types";
import { Bubble, Close, Code, Drop, FileLine, Folder, Grid, LinkLine, Pencil, Picture, PinLine } from "../../components/icons";
import { Front, openStyle } from "../notch/Pockets";
import type { TabProps } from "./types";

const MAX = 6;
const PLACES = [
  { key: "all", label: "All", Icon: Grid },
  { key: "pinned", label: "Pinned", Icon: PinLine },
  { key: "link", label: "Links", Icon: LinkLine },
  { key: "image", label: "Images", Icon: Picture },
  { key: "file", label: "Files", Icon: FileLine },
  { key: "color", label: "Colours", Icon: Drop },
  { key: "code", label: "Code", Icon: Code },
  { key: "notes", label: "Notes", Icon: Pencil },
  { key: "replies", label: "Replies", Icon: Bubble },
];

export default function PocketPicker({ s, update, pro }: TabProps) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [list, setList] = useState(s.notch.pocketList);
  const saved = s.notch.pocketList.join();
  const withCollections = pro && s.history.collections;

  useEffect(() => setList(s.notch.pocketList), [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const load = () => void api.getCollections().then(setCollections);
    load();
    return subscribeAll([onCollectionsChanged(load)]);
  }, []);

  const places: { key: string; label: string; icon: ReactNode }[] = [
    ...PLACES.filter(({ key }) => (key !== "notes" || s.capture.enabled) && (key !== "replies" || s.history.replies) && (key !== "pinned" || s.history.pinsEnabled)).map(({ key, label, Icon }) => ({
      key,
      label,
      icon: <Icon className="size-3.5" />,
    })),
    ...(withCollections ? collections : []).map((c) => ({ key: `c:${c.id}`, label: c.name, icon: c.emoji ? <span className="text-[11px] leading-none">{c.emoji}</span> : <Folder className="size-3.5" /> })),
  ];
  const chosen = list.flatMap((k) => places.find((p) => p.key === k) ?? []);
  const rest = places.filter((p) => !list.includes(p.key));
  const full = list.length >= MAX;

  function save(next: string[]) {
    setList(next);
    if (next.join() !== saved) update((d) => void (d.notch.pocketList = next));
  }

  /** Pockets that are switched off elsewhere keep their place at the end. */
  const withHidden = (keys: string[]) => [...keys, ...list.filter((k) => !keys.includes(k) && !places.some((p) => p.key === k))];

  function onKeyDown(e: KeyboardEvent, key: string) {
    const keys = chosen.map((p) => p.key);
    const i = keys.indexOf(key);
    const j = i + (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0);
    if (j !== i && keys[j]) {
      e.preventDefault();
      [keys[i], keys[j]] = [keys[j], keys[i]];
      save(withHidden(keys));
    } else if ((e.key === "Backspace" || e.key === "Delete") && key !== "all") {
      e.preventDefault();
      save(list.filter((k) => k !== key));
    }
  }

  return (
    <div className="px-3.5 py-3">
      <div className="text-[13px]">Your pockets</div>
      <div className="mt-0.5 text-[11px] text-black/60 dark:text-white/60">Drag to change the order. Anything you leave out stays in the ⋯ menu.</div>
      <Reorder.Group axis="x" values={chosen.map((p) => p.key)} onReorder={(keys: string[]) => setList(withHidden(keys))} className="mt-3 flex h-[56px] items-end gap-2 rounded-lg bg-black/[0.05] px-2.5 pb-2 dark:bg-black/30" style={openStyle(s.notch.accentColor)}>
        {chosen.map((p, i) => (
          <Reorder.Item
            key={p.key}
            value={p.key}
            tabIndex={0}
            aria-label={`${p.label}, pocket ${i + 1} of ${chosen.length}. Arrow keys move it${p.key === "all" ? "" : ", Delete removes it"}.`}
            className="group/pocket relative h-[38px] min-w-0 flex-1 cursor-grab rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand active:cursor-grabbing"
            whileDrag={{ scale: 1.06, zIndex: 5 }}
            onDragEnd={() => save(list)}
            onKeyDown={(e) => onKeyDown(e, p.key)}
          >
            <Front name={p.key} on={i === 0} open={false} icon={p.icon} label={p.label} />
            {p.key !== "all" && (
              <button
                aria-label={`Remove ${p.label}`}
                title="Remove"
                tabIndex={-1}
                className="absolute -top-1.5 -right-1.5 z-10 flex size-4 items-center justify-center rounded-full bg-[#1d1d1f] text-white opacity-0 shadow group-hover/pocket:opacity-100 dark:bg-white dark:text-black"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => save(list.filter((k) => k !== p.key))}
              >
                <Close className="size-2" />
              </button>
            )}
          </Reorder.Item>
        ))}
      </Reorder.Group>
      {rest.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[11px] text-black/60 dark:text-white/60">{full ? `${MAX} is the most that fits. Remove one to add:` : "Add:"}</span>
          {rest.map((p) => (
            <button key={p.key} disabled={full} className="btn btn-sm" onClick={() => save([...list, p.key])}>
              {p.icon}
              {p.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
