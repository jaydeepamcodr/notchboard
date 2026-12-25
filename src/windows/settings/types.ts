import type { Settings } from "../../lib/types";

export interface TabProps {
  s: Settings;
  update: (change: (d: Settings) => void) => Promise<void>;
  pro: boolean;
}
