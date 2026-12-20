import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { SettingContainer } from "@/components/ui/SettingContainer";
import { Button } from "@/components/ui/Button";

/** App listens for it and shows onboarding as an inert preview. */
export const PREVIEW_ONBOARDING_EVENT = "popsicle-preview-onboarding";

/** Settings → About: the guide on the bar again (popsicle/guide.rs). */
export function WelcomeAgain() {
  const { t } = useTranslation();
  return (
    <SettingContainer
      title={t("popsicle.welcomeAgain.title")}
      description={t("popsicle.welcomeAgain.description")}
      grouped
    >
      <Button
        variant="secondary"
        size="md"
        onClick={() => invoke("popsicle_guide_replay").catch(() => {})}
      >
        {t("popsicle.welcomeAgain.button")}
      </Button>
    </SettingContainer>
  );
}
