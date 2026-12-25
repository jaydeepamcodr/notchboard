import { Section, Segmented, Select, SwitchRow, Row } from "./controls";
import type { TabProps } from "./types";

export default function GeneralTab({ s, update }: TabProps) {
  return (
    <>
      <Section title="Appearance">
        <Row label="Mode" hint="System follows your Mac's light or dark setting.">
          <Segmented
            value={s.general.appearance}
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
            onChange={(v) => update((d) => void (d.general.appearance = v))}
          />
        </Row>
      </Section>
      <Section title="Startup">
        <SwitchRow label="Launch at login" checked={s.general.launchAtLogin} onChange={(v) => update((d) => void (d.general.launchAtLogin = v))} />
        <SwitchRow
          label="Show menu bar icon"
          hint="When hidden, open Notchboard again from Applications to get to Settings."
          checked={s.general.showMenuBarIcon}
          onChange={(v) => update((d) => void (d.general.showMenuBarIcon = v))}
        />
      </Section>
      <Section title="Help">
        <SwitchRow
          label="Show tips"
          hint="One short tip at a time at the bottom of the panel. Turn off and on to see them all again."
          checked={s.general.tips}
          onChange={(v) =>
            update((d) => {
              d.general.tips = v;
              if (v) d.state.tipsShown = 0;
            })
          }
        />
      </Section>
      <Section title="Feedback">
        <SwitchRow label="Haptic feedback" hint="A light tick on the trackpad when something is copied." checked={s.general.haptics} onChange={(v) => update((d) => void (d.general.haptics = v))} />
        <SwitchRow label="Sounds" checked={s.general.sounds} onChange={(v) => update((d) => void (d.general.sounds = v))} />
        <Row label="Copy sound" disabled={!s.general.sounds}>
          <Select
            value={s.confirm.sound}
            disabled={!s.general.sounds}
            options={[
              { value: "none", label: "None" },
              { value: "pop", label: "Pop" },
              { value: "tick", label: "Tink" },
            ]}
            onChange={(v) => update((d) => void (d.confirm.sound = v))}
          />
        </Row>
      </Section>
    </>
  );
}
