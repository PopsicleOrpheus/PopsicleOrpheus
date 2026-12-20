import React from "react";
import { MASCOT_ASPECT, PopsicleMascot } from "@/popsicle/brand/PopsicleMascot";

interface MascotProps {
  /** Height in px. */
  size: number;
  /** Wave once on arrival, or high-five (re-key it to play again). */
  animation?: "wave" | "slap" | null;
}

/** Popsicle's mascot (Handy's glove before), optionally animated. */
export const Mascot: React.FC<MascotProps> = ({ size, animation = null }) => (
  <span
    style={{ width: size * MASCOT_ASPECT, height: size }}
    className={`relative block origin-[50%_90%] select-none ${animation === "wave" ? "animate-wave" : animation === "slap" ? "animate-slap" : ""}`}
  >
    <PopsicleMascot height={size} className="absolute inset-0 h-full w-full" />
  </span>
);
