import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { Radio } from "@/components/ui/Radio";
import {
  OnboardingShell,
  ScreenHeader,
  ScreenMain,
} from "@/components/onboarding/OnboardingShell";
import { PopsicleLogo } from "@/popsicle/brand/PopsicleLogo";
import { useSettings } from "@/hooks/useSettings";
import { getSupportedLanguage, setAppLanguage } from "@/i18n";
import "./onboarding.css";

/** The languages Popsicle speaks, each written in itself (so not in i18n:
 *  whoever doesn't read the current one still finds theirs). */
const CHOICES = [
  { code: "en", name: "English", line: "PopsicleOrpheus in English" },
  { code: "it", name: "Italiano", line: "PopsicleOrpheus in italiano" },
] as const;

// The mascot hops out of the logo on the first visit only.
let popped = false;

interface LanguageScreenProps {
  progress: { index: number; count: number };
  /** Welcome again: changes the window's language without saving it. */
  preview: boolean;
  onContinue: () => void;
}

/**
 * Onboarding's first screen: English or Italiano. The choice shows at once,
 * here and in every window, and the rest of onboarding follows it. Already
 * picked: the Mac's language if Popsicle speaks it, English otherwise.
 */
export function LanguageScreen({
  progress,
  preview,
  onContinue,
}: LanguageScreenProps) {
  const { t, i18n } = useTranslation();
  const { updateSetting } = useSettings();
  const current = getSupportedLanguage(i18n.language) ?? "en";
  const [pop] = useState(() => !popped);
  useEffect(() => {
    popped = true;
  }, []);

  const choose = (code: string) => {
    // Welcome again: this window only, put back when it ends. Telling the
    // other windows would leave them in a language nobody saved.
    if (preview) {
      void i18n.changeLanguage(getSupportedLanguage(code) ?? "en");
      return;
    }
    setAppLanguage(code);
    updateSetting("app_language", code);
  };

  return (
    <OnboardingShell
      progress={progress}
      primary={
        <Button
          variant="primary"
          size="lg"
          onClick={() => {
            // Saved even when they keep the one already picked.
            if (!preview) updateSetting("app_language", current);
            onContinue();
          }}
        >
          {t("onboarding.shell.continue")}
        </Button>
      }
    >
      <ScreenMain
        header={
          <>
            <div className={`mb-[14px] leading-none ${pop ? "ob-pop" : ""}`}>
              {/* Its mascot is the guide, which hops out of the key. */}
              <PopsicleLogo width={170} hideMascot />
            </div>
            <ScreenHeader
              title={t("onboarding.language.title")}
              sub={t("onboarding.language.sub")}
            />
          </>
        }
      >
        <div
          role="radiogroup"
          aria-label={t("onboarding.language.label")}
          className="mx-auto grid w-full max-w-[460px] grid-cols-2 gap-[12px]"
        >
          {CHOICES.map((c) => {
            const on = c.code === current;
            return (
              <button
                key={c.code}
                type="button"
                role="radio"
                aria-checked={on}
                lang={c.code}
                onClick={() => choose(c.code)}
                className={`flex cursor-pointer items-center gap-[12px] rounded-panel border-[1.5px] bg-surface px-[18px] py-[16px] text-start transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-primary ${
                  on
                    ? "border-plum-pick"
                    : "border-line-strong hover:border-ink-3"
                }`}
              >
                <Radio checked={on} />
                <span className="flex min-w-0 flex-col">
                  <span className="text-body font-semibold text-text">
                    {c.name}
                  </span>
                  <span className="text-small text-ink-2">{c.line}</span>
                </span>
              </button>
            );
          })}
        </div>
      </ScreenMain>
    </OnboardingShell>
  );
}
