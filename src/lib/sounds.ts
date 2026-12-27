/**
 * 27 Dec: short notification tones, made in the browser with Web Audio (no sound files to
 * download). Each event has its own tune so you can tell them apart without looking:
 *  - payment:  two bright notes, "ka-ching" (a fee or subscription payment came in)
 *  - accepted: three rising notes (Super Admin verified a subscription payment)
 *  - referral: a quick sparkle of four notes (a new library joined through a referral)
 */
export type Tone = "payment" | "accepted" | "referral";

const KEY = "lp-sounds";
const TUNES: Record<Tone, { f: number; at: number; len: number; type: OscillatorType }[]> = {
  payment: [
    { f: 1318.5, at: 0, len: 0.12, type: "triangle" },
    { f: 1760, at: 0.1, len: 0.3, type: "triangle" },
  ],
  accepted: [
    { f: 523.25, at: 0, len: 0.16, type: "sine" },
    { f: 659.25, at: 0.13, len: 0.16, type: "sine" },
    { f: 783.99, at: 0.26, len: 0.38, type: "sine" },
  ],
  referral: [
    { f: 987.77, at: 0, len: 0.1, type: "square" },
    { f: 1174.66, at: 0.08, len: 0.1, type: "square" },
    { f: 1567.98, at: 0.16, len: 0.1, type: "square" },
    { f: 1975.53, at: 0.24, len: 0.28, type: "square" },
  ],
};

export function soundsOn(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(KEY) !== "off";
}

export function setSoundsOn(on: boolean) {
  window.localStorage.setItem(KEY, on ? "on" : "off");
}

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  return ctx;
}

/** Phones only allow sound after the first tap: unlock once on the first touch / click. */
export function unlockSoundsOnFirstTap() {
  if (typeof window === "undefined") return;
  const unlock = () => {
    void audio()?.resume();
    window.removeEventListener("pointerdown", unlock);
  };
  window.addEventListener("pointerdown", unlock, { once: true });
}

const recent = new Map<string, number>();

/** Plays a tone. The same `id` within 5 s plays once (two devices / events for one payment). */
export function playTone(tone: Tone, id?: string) {
  if (!soundsOn()) return;
  if (id) {
    const now = Date.now();
    if ((recent.get(id) ?? 0) > now - 5000) return;
    recent.set(id, now);
  }
  const ac = audio();
  if (!ac) return;
  if (ac.state === "suspended") void ac.resume();
  const t0 = ac.currentTime + 0.02;
  for (const n of TUNES[tone]) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = n.type;
    osc.frequency.value = n.f;
    const peak = n.type === "square" ? 0.06 : 0.18;
    gain.gain.setValueAtTime(0.0001, t0 + n.at);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + n.at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.len);
    osc.connect(gain).connect(ac.destination);
    osc.start(t0 + n.at);
    osc.stop(t0 + n.at + n.len + 0.02);
  }
  if ("vibrate" in navigator) navigator.vibrate?.(tone === "accepted" ? [60, 40, 60] : 40);
}
