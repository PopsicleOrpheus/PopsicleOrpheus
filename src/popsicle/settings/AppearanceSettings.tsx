import { useTranslation } from "react-i18next";
import { Check, Lock } from "lucide-react";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { ThemeSelector } from "@/components/settings/ThemeSelector";
import { BrandIcon } from "@/popsicle/brand/BrandArt";
import { PopsicleLogo } from "@/popsicle/brand/PopsicleLogo";
import { useBrand } from "@/popsicle/brand/useBrand";
import { BRANDS, isUnlocked, type BrandTheme } from "@/popsicle/brand/themes";
import { useMascotExtras } from "@/popsicle/bar/extras";

/**
 * Settings → Appearance: Popsicle's look, one choice for the whole app (the
 * mascot's color in the logo, the onboarding and the Dock; Settings' colors
 * and tint; the welcome; the menu bar panel), "Original" by default; some
 * unlock with the days of use, like the hats; and light or dark.
 */
export function AppearanceSettings() {
  const { t } = useTranslation();
  const [brand, setBrand] = useBrand();
  const [{ days }] = useMascotExtras();
  const serious = BRANDS.filter((b) => !b.playful && !b.unlockDays);
  const playful = BRANDS.filter((b) => b.playful && !b.unlockDays);
  const prizes = BRANDS.filter((b) => b.unlockDays);

  const card = (b: BrandTheme) => {
    const on = b.id === brand.id;
    const locked = !isUnlocked(b, days);
    const name = t(`popsicle.appearance.looks.${b.id}`);
    return (
      <button
        key={b.id}
        type="button"
        role="radio"
        aria-checked={on}
        aria-label={name}
        disabled={locked}
        onClick={() => setBrand(b.id)}
        className={`group relative flex flex-col items-center gap-1.5 rounded-xl border px-2 pt-3 pb-2.5 transition-[border-color,background-color,box-shadow] focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-primary ${
          on
            ? "border-logo-primary bg-logo-primary/8 shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-logo-primary)_18%,transparent)]"
            : locked
              ? "cursor-not-allowed border-dashed border-line"
              : "cursor-pointer border-line hover:border-line-strong/60 hover:bg-wash"
        }`}
      >
        <BrandIcon
          brand={b}
          mascot={b.mascot}
          size={60}
          glass
          className={
            locked
              ? "opacity-45 grayscale-[.6]"
              : "transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-[1.04]"
          }
        />
        <span
          className={`text-[12px] leading-tight ${on ? "font-semibold" : "font-medium text-ink-2"}`}
        >
          {name}
        </span>
        {locked ? (
          <span className="flex items-center gap-0.5 text-[10px] leading-none text-ink-3">
            <Lock className="size-2.5" />
            {t("popsicle.settings.extras.days", { count: b.unlockDays })}
          </span>
        ) : (
          /* The look's accent, as Settings will wear it. */
          <span
            aria-hidden="true"
            className="h-1 w-8 rounded-full"
            style={{ background: b.strong }}
          />
        )}
        {on && (
          <span className="absolute top-1.5 right-1.5 grid size-[18px] place-items-center rounded-full bg-background-ui text-white">
            <Check className="size-3" strokeWidth={3} />
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      {/* How it looks now. */}
      <div className="flex items-center justify-center rounded-2xl border border-line bg-surface py-7 shadow-[0_1px_2px_rgba(29,39,64,.05),0_8px_24px_-18px_rgba(29,39,64,.25)]">
        <PopsicleLogo width={260} />
      </div>

      <SettingsGroup
        title={t("popsicle.appearance.logo.title")}
        description={t("popsicle.appearance.logo.description")}
      >
        <div className="px-4 py-4" role="radiogroup">
          <div className="grid grid-cols-4 gap-2.5">{serious.map(card)}</div>
          <h3 className="mt-5 mb-2 px-0.5 text-[12px] font-semibold text-ink-2">
            {t("popsicle.appearance.playful")}
          </h3>
          <div className="grid grid-cols-4 gap-2.5">{playful.map(card)}</div>
          <h3 className="mt-5 mb-0.5 px-0.5 text-[12px] font-semibold text-ink-2">
            {t("popsicle.appearance.prizes")}
          </h3>
          <p className="mt-0 mb-2 px-0.5 text-[12px] text-ink-3">
            {t("popsicle.appearance.prizesHint", { count: days })}
          </p>
          <div className="grid grid-cols-4 gap-2.5">{prizes.map(card)}</div>
        </div>
      </SettingsGroup>

      <SettingsGroup title={t("popsicle.appearance.mode")}>
        <ThemeSelector descriptionMode="tooltip" grouped={true} />
      </SettingsGroup>
    </div>
  );
}
