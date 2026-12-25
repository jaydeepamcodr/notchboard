import { BRAND } from "../../components/brand";
import PocketPicker from "./PocketPicker";
import { Row, Section, Select, Slider, SwitchRow, Advanced } from "./controls";
import type { TabProps } from "./types";

const ACCENTS = [BRAND, "#0A84FF", "#30D158", "#FF375F", "#BF5AF2", "#64D2FF"];

export default function NotchTab(props: TabProps) {
  const { s, update, pro } = props;
  const n = s.notch;
  const c = s.confirm;
  return (
    <>
      <Section title="Notch panel">
        <SwitchRow label="Show Notchboard in the notch" hint="Turn off to keep only the menu bar icon and shortcuts." checked={n.enabled} onChange={(v) => update((d) => void (d.notch.enabled = v))} />
        <SwitchRow label="Open when the pointer rests on the notch" checked={n.openOnHover} disabled={!n.enabled} onChange={(v) => update((d) => void (d.notch.openOnHover = v))} />
        <SwitchRow label="Open when you drag something to the notch" hint="Drop files, pictures, links or text to keep them as cards." checked={n.dropIn} disabled={!n.enabled || !s.history.enabled} onChange={(v) => update((d) => void (d.notch.dropIn = v))} />
        <SwitchRow label="Keep open" hint="Adds this to the ⋯ menu: the panel then stays open while you paste or drag several things." checked={n.keepOpen} disabled={!n.enabled} onChange={(v) => update((d) => void (d.notch.keepOpen = v))} />
      </Section>

      <Section title="Pockets">
        <SwitchRow label="Pockets under your cards" hint="Rest on a pocket to look inside, or drop a card on it. Turn off for a list at the side." checked={n.pockets} disabled={!n.enabled} onChange={(v) => update((d) => void (d.notch.pockets = v))} />
        {n.pockets && n.enabled && <PocketPicker {...props} />}
        <SwitchRow
          label="Open the pocket you need"
          hint="Opens on the pocket you use most in the app in front, like Replies in Mail. Right after a copy it always shows everything. What it learns stays on this Mac."
          checked={n.smartPocket}
          disabled={!n.enabled || !n.pockets}
          onChange={(v) => update((d) => void (d.notch.smartPocket = v))}
        />
      </Section>

      <Section title="Look" note={pro ? undefined : "Themes and accent colours are part of Pro."}>
        <Row label="Cards">
          <Select
            value={n.layout}
            options={[
              { value: "grid", label: "Small, two rows" },
              { value: "row", label: "Large, one row" },
            ]}
            onChange={(v) => update((d) => void (d.notch.layout = v))}
          />
        </Row>
        <SwitchRow label="Day labels" hint="Shows where today ends and yesterday or older copies begin." checked={s.history.dayLabels} disabled={!s.history.enabled} onChange={(v) => update((d) => void (d.history.dayLabels = v))} />
        <Row label="Theme" pro locked={!pro}>
          <Select
            value={n.theme}
            disabled={!pro}
            options={[
              { value: "dark", label: "Solid" },
              { value: "glass", label: "Glass" },
              { value: "color", label: "Tinted" },
            ]}
            onChange={(v) => update((d) => void (d.notch.theme = v))}
          />
        </Row>
        <Row label="Accent colour" pro locked={!pro}>
          <div className="flex gap-1.5">
            {ACCENTS.map((a) => (
              <button
                key={a}
                disabled={!pro}
                onClick={() => update((d) => void (d.notch.accentColor = a))}
                className={`size-5 rounded-full disabled:opacity-40 ${n.accentColor === a ? "ring-2 ring-black/50 ring-offset-1 dark:ring-white/70" : ""}`}
                style={{ background: a }}
                aria-label={a}
              />
            ))}
          </div>
        </Row>
      </Section>

      <Section title="Copy confirmation">
        <SwitchRow label="Show a confirmation in the notch when you copy" checked={c.enabled} onChange={(v) => update((d) => void (d.confirm.enabled = v))} />
        <SwitchRow label="Show a preview of what was copied" checked={c.showPreview} disabled={!c.enabled} onChange={(v) => update((d) => void (d.confirm.showPreview = v))} />
      </Section>

      <Advanced>
        <Section title="Panel">
          <Row label="Hover delay" disabled={!n.enabled || !n.openOnHover}>
            <Slider value={n.hoverDelayMs} min={100} max={1000} step={50} format={(v) => `${v} ms`} disabled={!n.enabled || !n.openOnHover} onChange={(v) => update((d) => void (d.notch.hoverDelayMs = v))} />
          </Row>
          <Row label="Close after leaving" disabled={!n.enabled}>
            <Slider value={n.closeDelayMs} min={100} max={2000} step={100} format={(v) => `${v} ms`} disabled={!n.enabled} onChange={(v) => update((d) => void (d.notch.closeDelayMs = v))} />
          </Row>
          <SwitchRow label="Show a badge with new items" hint="Counts copies since you last opened the shelf." checked={n.showBadge} disabled={!n.enabled} onChange={(v) => update((d) => void (d.notch.showBadge = v))} />
          <SwitchRow label="Hide when an app is full screen" hint="Reminders still show." checked={n.hideInFullscreen} disabled={!n.enabled} onChange={(v) => update((d) => void (d.notch.hideInFullscreen = v))} />
          <Row label="Display" hint="Macs without a notch get a small pill at the top of the screen." disabled={!n.enabled}>
            <Select
              value={n.display}
              disabled={!n.enabled}
              options={[
                { value: "builtin", label: "Built-in display" },
                { value: "main", label: "Main display" },
                { value: "all", label: pro ? "Display with the pointer" : "Display with the pointer (Pro)", disabled: !pro },
              ]}
              onChange={(v) => update((d) => void (d.notch.display = v))}
            />
          </Row>
          <Row label="Animation" pro locked={!pro}>
            <Select
              value={n.animation}
              disabled={!pro}
              options={[
                { value: "spring", label: "Spring" },
                { value: "fade", label: "Fade" },
                { value: "minimal", label: "Minimal" },
              ]}
              onChange={(v) => update((d) => void (d.notch.animation = v))}
            />
          </Row>
        </Section>
        <Section title="Confirmation details">
          <SwitchRow label="Show the app it came from" checked={c.showSourceIcon} disabled={!c.enabled} onChange={(v) => update((d) => void (d.confirm.showSourceIcon = v))} />
          <SwitchRow label="Also confirm copies made from the shelf" checked={c.confirmOwnCopies} disabled={!c.enabled} onChange={(v) => update((d) => void (d.confirm.confirmOwnCopies = v))} />
          <Row label="Duration" disabled={!c.enabled}>
            <Slider value={c.durationMs} min={800} max={3000} step={100} format={(v) => `${(v / 1000).toFixed(1)} s`} disabled={!c.enabled} onChange={(v) => update((d) => void (d.confirm.durationMs = v))} />
          </Row>
        </Section>
      </Advanced>
    </>
  );
}
