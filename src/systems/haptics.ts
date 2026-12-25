import { Preferences } from "@capacitor/preferences";

/** A light buzz for on-screen buttons. Does nothing where the device can't vibrate. */

const SETTING_KEY = "vibrationOn"; // kept apart from the save, so NEW GAME doesn't reset it
const PULSE_MS = 12;

let vibrationOn = true;

export function vibrate(): void {
  if (vibrationOn) navigator.vibrate?.(PULSE_MS);
}

export function isVibrationOn(): boolean {
  return vibrationOn;
}

export function setVibrationOn(on: boolean): void {
  vibrationOn = on;
  Preferences.set({ key: SETTING_KEY, value: on ? "1" : "0" }).catch(() => { /* best effort */ });
}

/** Applies the stored on/off choice (default on). */
export async function loadVibrationSetting(): Promise<void> {
  const { value } = await Preferences.get({ key: SETTING_KEY });
  vibrationOn = value !== "0";
}
