import { useEffect } from "react";
import { AlienPopsicle } from "@/popsicle/brand/AlienPopsicle";
import "./mascot-voice.css";

interface MascotVoiceProps {
  /** Popsicle between the two sides of the voice (off: drawn elsewhere). */
  avatar?: boolean;
  /** Smoothed mic levels, 0–1, low frequencies first. */
  levels: number[];
  /** False until the first microphone samples arrive. */
  ready: boolean;
}

/**
 * The recording overlay's listening row: the mascot talking, with the voice
 * coming out of its mouth as waves that spread and fade.
 */
export function MascotVoice({
  levels,
  ready,
  avatar = true,
}: MascotVoiceProps) {
  const mean = levels.length
    ? levels.reduce((sum, v) => sum + v, 0) / levels.length
    : 0;
  const voice = ready ? Math.min(1, Math.pow(mean, 0.6) * 1.8) : 0;
  // The capsule's edge pulses with the voice (mascot-voice.css): the level
  // goes on the page, where the capsule can read it.
  useEffect(() => {
    document.documentElement.style.setProperty("--pb-voice", voice.toFixed(3));
  }, [voice]);
  useEffect(
    () => () => document.documentElement.style.setProperty("--pb-voice", "0"),
    [],
  );

  // A cone: small next to Popsicle, wider and fainter going out.
  const last = Math.max(1, levels.length - 1);
  const bar = (v: number, i: number) => {
    const t = i / last;
    const spread = 0.5 + 0.7 * t;
    const height = 3 + Math.pow(v, 0.7) * 15 * spread;
    return {
      height: `${Math.max(3, Math.min(18, height))}px`,
      opacity: 1 - t * 0.55,
    };
  };
  const side = levels.slice(0, Math.ceil(levels.length / 2) + 1);

  return (
    <div className={`pv ${ready ? "ready" : "arming"}`}>
      <div className={`swave pv-wave pv-wave-l ${ready ? "ready" : "arming"}`}>
        {side.map((v, i) => <i key={i} style={bar(v, i * 2)} />).reverse()}
      </div>
      {/* Popsicle, simple and a little alien, in the bar's mic colors (the
        same one as on the screen's edge, buddy/). It only sways a little. */}
      {avatar && <AlienPopsicle id="pv" className="pv-alien" />}
      <div className={`swave pv-wave ${ready ? "ready" : "arming"}`}>
        {side.map((v, i) => (
          <i key={i} style={bar(v, i * 2)} />
        ))}
      </div>
    </div>
  );
}

/** Popsicle on its own, for the capsule's right end. */
/**
 * Popsicle in the capsule, drawn with a line like the bar's icons (choice C
 * in docs/mockups/spostare-avatar.html): the popsicle's outline, its stick
 * and two dots, in the capsule's text color.
 */
export function CapsuleAvatar({ ready }: { ready: boolean }) {
  return (
    <div className={`pv ${ready ? "ready" : "arming"}`}>
      <svg className="pv-line" viewBox="0 0 28 30" aria-hidden="true">
        <path
          d="M14 3c4 0 7 3 7 7v9c0 1.7-1.3 3-3 3h-8c-1.7 0-3-1.3-3-3v-9c0-4 3-7 7-7z M14 22v6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle className="pv-dot" cx="11.5" cy="12.5" r="1.3" />
        <circle className="pv-dot" cx="16.5" cy="12.5" r="1.3" />
      </svg>
    </div>
  );
}
