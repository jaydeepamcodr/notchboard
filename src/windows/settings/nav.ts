import * as bus from "../../lib/bus";

/** Switch the settings window to a tab (used by Pro tags and links inside tabs). */
export function openSettingsTab(tab: string) {
  bus.emit("settings:goto", tab);
}
