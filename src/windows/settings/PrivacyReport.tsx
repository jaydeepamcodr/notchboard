import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { onItemsChanged, subscribeAll } from "../../lib/events";
import { bytes } from "../../lib/format";
import type { PrivacyReport as Report } from "../../lib/types";
import { Row, Section } from "./controls";
import type { TabProps } from "./types";

const times = (n: number) => (n === 1 ? "once" : `${n} times`);
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long" });
const Count = ({ n }: { n: number }) => <span className="text-[13px] font-semibold tabular-nums">{n}</span>;

/** What is stored, what was kept out, and what goes over the internet. */
export default function PrivacyReport({ s }: { s: TabProps["s"] }) {
  const [r, setR] = useState<Report | null>(null);

  useEffect(() => {
    const load = () => void api.privacyReport().then(setR);
    load();
    return subscribeAll([onItemsChanged(load)]);
  }, []);

  if (!r) return null;
  const get = (what: Report["tallies"][number]["what"]) => r.tallies.find((t) => t.what === what);
  const n = (what: Report["tallies"][number]["what"]) => get(what)?.n ?? 0;
  const used = (what: "licence" | "titles") => {
    const t = get(what);
    return t ? `Used ${times(t.n)}, last on ${day(t.lastAt)}.` : "Not used yet.";
  };
  const since = get("since")?.lastAt;
  const refused = get("refused");

  return (
    <>
      <Section title="On this Mac">
        {r.saved ? (
          <Row label="Your history is encrypted" hint="Only Notchboard on this Mac can open it. The key is in your Keychain.">
            <span className="text-[12px] text-black/60 dark:text-white/60">
              {r.items} {r.items === 1 ? "item" : "items"} · {bytes(r.bytes)}
            </span>
          </Row>
        ) : (
          <Row
            label={<span className="font-semibold text-red-600 dark:text-red-400">Your saved history is closed</span>}
            hint="macOS didn't give Notchboard the key. Nothing is lost, but new copies are only kept until you quit. Quit, open Notchboard again and choose Always Allow."
          />
        )}
        <Row label="Private cards stored now" hint={"Cards you made private, and private copies until they remove themselves."}>
          <Count n={r.private} />
        </Row>
      </Section>

      <Section title="Kept out" note={since ? `Counted since ${day(since)}. Only the numbers are kept.` : undefined}>
        <Row label="Private copies protected" hint="Codes, cards, keys and the like.">
          <Count n={n("private")} />
        </Row>
        <Row label="Password manager and ignored app copies">
          <Count n={n("password") + n("ignored")} />
        </Row>
        <Row label="Tries to unlock that didn't work" hint={`${refused ? `Last on ${new Date(refused.lastAt).toLocaleString(undefined, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}. ` : ""}Closing the Touch ID window counts too.`}>
          <Count n={n("refused")} />
        </Row>
        <Row label="Clipboard cleared for you">
          <Count n={n("cleared")} />
        </Row>
      </Section>

      <Section title="Internet" note="Notchboard sends nothing else: no tracking, no reports, and never what you copy.">
        <Row label="Licence check" hint={`Sends your licence key to api.lemonsqueezy.com, only if you have one. ${used("licence")}`} />
        <Row
          label="Link titles"
          hint={s.history.fetchLinkTitles ? `Opens a page you copied the link of, to read its title. ${used("titles")}` : "Off. You can turn it on in Clipboard."}
        />
      </Section>
    </>
  );
}
