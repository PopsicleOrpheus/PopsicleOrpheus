import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  OnboardingShell,
  ScreenHeader,
  ScreenMain,
} from "@/components/onboarding/OnboardingShell";
import { BrandIcon } from "@/popsicle/brand/BrandArt";
import { applyBrand, useBrand } from "@/popsicle/brand/useBrand";
import { BRANDS, brandOf, type BrandId } from "@/popsicle/brand/themes";
import { StylePreview } from "@/popsicle/settings/BarSettings";
import {
  BAR_STYLES,
  DEFAULT_APPEARANCE,
  STYLE_COLORS,
  saveAppearance,
  watchAppearance,
  type BarAppearance,
  type BarStyle,
} from "@/popsicle/bar/appearance";

interface LookScreenProps {
  progress: { index: number; count: number };
  /** Welcome again: shows the choices without saving them. */
  preview: boolean;
  onBack: () => void;
  onContinue: () => void;
}

/** A card's frame: lit when it's the one chosen. */
const cardClass = (on: boolean) =>
  `group relative flex cursor-pointer flex-col items-center rounded-xl border transition-[border-color,background-color,box-shadow] focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-primary ${
    on
      ? "border-logo-primary bg-logo-primary/8 shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-logo-primary)_18%,transparent)]"
      : "border-line hover:border-line-strong/60 hover:bg-wash"
  }`;

const Tick = () => (
  <span className="absolute top-1 right-1 grid size-[16px] place-items-center rounded-full bg-background-ui text-white">
    <Check className="size-2.5" strokeWidth={3} />
  </span>
);

/**
 * Onboarding: the look (Settings → Appearance) and the bar's style
 * (Settings → Bar), ours already chosen. Each choice shows at once: the
 * window and the guide take the look's colors, the bar on screen its style.
 */
export function LookScreen({
  progress,
  preview,
  onBack,
  onContinue,
}: LookScreenProps) {
  const { t } = useTranslation();
  const [savedBrand, saveBrand] = useBrand();
  // In a preview nothing is saved: the choice stays on this screen.
  const [previewBrand, setPreviewBrand] = useState<BrandId | null>(null);
  const brand = previewBrand ? brandOf(previewBrand) : savedBrand;
  const chooseBrand = (id: BrandId) =>
    preview ? setPreviewBrand(id) : saveBrand(id);
  // A preview still shows it on this window, and puts the saved one back.
  useEffect(() => {
    if (!previewBrand) return;
    applyBrand(brandOf(previewBrand));
  }, [previewBrand]);
  const saved = useRef(savedBrand);
  saved.current = savedBrand;
  useEffect(() => () => applyBrand(saved.current), []);

  const [bar, setBar] = useState<BarAppearance>(DEFAULT_APPEARANCE);
  // Choices made here win over the store echoing them back.
  const latest = useRef(bar);
  useEffect(() => {
    const stop = watchAppearance((a) => {
      latest.current = a;
      setBar(a);
    });
    return () => {
      stop.then((s) => s());
    };
  }, []);
  const chooseStyle = (style: BarStyle) => {
    // A style comes with its own colors, as in Settings → Bar.
    const next = {
      ...latest.current,
      style,
      ...STYLE_COLORS[style],
      glassAdaptive: true,
    };
    latest.current = next;
    setBar(next);
    if (!preview) saveAppearance(next).catch(() => {});
  };

  return (
    <OnboardingShell
      progress={progress}
      onBack={onBack}
      onSkip={onContinue}
      primary={
        <Button variant="primary" size="lg" onClick={onContinue}>
          {t("onboarding.shell.continue")}
        </Button>
      }
    >
      <ScreenMain
        align="stretch"
        header={
          <ScreenHeader
            title={t("onboarding.look.title")}
            sub={t("onboarding.look.sub")}
          />
        }
      >
        <section className="text-start">
          <h2 className="m-0 flex items-baseline gap-2 text-small font-semibold">
            {t("onboarding.look.colors")}
            <span className="font-normal text-ink-3">
              {t("onboarding.look.colorsHint")}
            </span>
          </h2>
          <div
            role="radiogroup"
            aria-label={t("onboarding.look.colors")}
            className="mt-2 grid grid-cols-6 gap-2"
          >
            {BRANDS.filter((b) => !b.unlockDays).map((b) => {
              const on = b.id === brand.id;
              const name = t(`popsicle.appearance.looks.${b.id}`);
              return (
                <button
                  key={b.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={name}
                  onClick={() => chooseBrand(b.id)}
                  className={`${cardClass(on)} gap-1 px-1 pt-2 pb-1.5`}
                >
                  <BrandIcon
                    brand={b}
                    mascot={b.mascot}
                    size={40}
                    glass
                    className="transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-[1.05]"
                  />
                  <span
                    className={`max-w-full truncate text-[11px] leading-tight ${on ? "font-semibold" : "text-ink-2"}`}
                  >
                    {name}
                  </span>
                  {on && <Tick />}
                </button>
              );
            })}
          </div>
        </section>

        <section className="mt-5 text-start">
          <h2 className="m-0 flex items-baseline gap-2 text-small font-semibold">
            {t("onboarding.look.bar")}
            <span className="font-normal text-ink-3">
              {t("onboarding.look.barHint")}
            </span>
          </h2>
          <div
            role="radiogroup"
            aria-label={t("onboarding.look.bar")}
            className="mt-2 grid grid-cols-5 gap-2"
          >
            {BAR_STYLES.map((style) => {
              const on = bar.style === style;
              return (
                <button
                  key={style}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => chooseStyle(style)}
                  className={`${cardClass(on)} gap-2.5 px-2 pt-4 pb-2.5`}
                >
                  <span className="origin-center scale-[1.35] transition-transform duration-200 group-hover:scale-[1.45]">
                    <StylePreview style={style} />
                  </span>
                  <span
                    className={`text-[12px] leading-tight ${on ? "font-semibold" : "text-ink-2"}`}
                  >
                    {t(`popsicle.settings.style.${style}`)}
                  </span>
                  {on && <Tick />}
                </button>
              );
            })}
          </div>
        </section>
      </ScreenMain>
    </OnboardingShell>
  );
}
