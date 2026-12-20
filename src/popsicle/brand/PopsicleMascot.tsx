import "./mascot.css";
import { MascotArt, MASCOT_ASPECT } from "./BrandArt";

/**
 * The Popsicle mascot on its own: the logo, blinking now and then (unless
 * motion is reduced). Used by onboarding and the drop overlay.
 */
export { MASCOT_ASPECT };

export function PopsicleMascot({
  height = 64,
  className,
  blink = true,
}: {
  height?: number | string;
  className?: string;
  blink?: boolean;
}) {
  const width = typeof height === "number" ? height * MASCOT_ASPECT : undefined;
  return (
    <MascotArt
      width={width}
      height={height}
      className={`pm-logo ${className ?? ""}`}
      blink={blink}
    />
  );
}
