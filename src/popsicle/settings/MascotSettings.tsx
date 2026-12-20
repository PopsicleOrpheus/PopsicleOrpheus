import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRewards } from "@/popsicle/freezer/trophies";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { Button } from "@/components/ui/Button";
import { Dropdown } from "@/components/ui/Dropdown";
import { SettingContainer } from "@/components/ui/SettingContainer";
import {
  BUDDY_SIZES,
  useBuddySize,
  type BuddySize,
} from "@/popsicle/brand/useBuddySize";
import { useBuddyHelps } from "@/popsicle/buddy/useBuddyHelps";
import {
  FREEZER_SIZES,
  POPSICLE_KEY,
  ROOM_KEY,
  useFreezerSize,
  type FreezerSize,
} from "@/popsicle/freezer/useFreezerSize";
import {
  useSurprisesSetting,
  season,
  useMascotExtras,
} from "@/popsicle/bar/extras";

/*
 * Settings → Bar and look → Mascot (docs/PREMI.md): the numbers, the way
 * into the Freezer, where the rewards live (trophies, hats, paintings,
 * records), and the switches for what the mascot does on its own. The
 * counting is Rust's (popsicle/rewards.rs); this page only shows it.
 */

/** "3 h 20 min", "45 min", "under a minute". */
function useDuration() {
  const { t } = useTranslation();
  return (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    if (minutes < 1) return t("popsicle.rewards.time.lessThanMinute");
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return t("popsicle.rewards.time.minutes", { count: rest });
    if (rest === 0) return t("popsicle.rewards.time.hours", { count: hours });
    return t("popsicle.rewards.time.hoursMinutes", { hours, minutes: rest });
  };
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div
      data-ui="card"
      className="flex flex-col gap-0.5 rounded-2xl border border-line bg-surface px-3 py-2.5"
    >
      <span
        data-ui="title"
        className="text-[20px] font-[650] leading-tight tabular-nums"
      >
        {value}
      </span>
      <span className="text-[11.5px] text-ink-2">{label}</span>
    </div>
  );
}

/** The opening when the app opens (popsicle/intro.rs), on or off. */
function useIntroSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => {
    invoke<boolean>("popsicle_intro_enabled").then(setOn, () => {});
  }, []);
  const set = (value: boolean) => {
    setOn(value);
    invoke("popsicle_set_intro", { enabled: value }).catch(() => setOn(!value));
  };
  return [on, set];
}

export function MascotSettings() {
  const { t } = useTranslation();
  const rewards = useRewards();
  const duration = useDuration();
  const [extras, setExtras] = useMascotExtras();
  const [surprises, setSurprises] = useSurprisesSetting();
  const [size, setSize] = useBuddySize();
  const [roomSize, setRoomSize] = useFreezerSize(ROOM_KEY);
  const [popSize, setPopSize] = useFreezerSize(POPSICLE_KEY);
  const [helps, setHelps] = useBuddyHelps();
  const [intro, setIntro] = useIntroSetting();
  // Tips (popsicle/tips.rs): on unless "Don't show again".
  const [tips, setTips] = useState(true);
  useEffect(() => {
    invoke<boolean>("popsicle_tips_enabled").then(setTips, () => {});
  }, []);
  const seasonNow = season();

  if (!rewards) return null;
  const won = rewards.trophies.filter((t) => t.unlocked).length;
  const number = (n: number) => n.toLocaleString();

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <div className="grid grid-cols-2 gap-2">
        <Stat
          value={number(rewards.daysOfUse)}
          label={t("popsicle.rewards.stats.days", {
            count: rewards.daysOfUse,
          })}
        />
        <Stat
          value={number(rewards.words)}
          label={t("popsicle.rewards.stats.words", { count: rewards.words })}
        />
        <Stat
          value={duration(rewards.savedSeconds)}
          label={t("popsicle.rewards.stats.saved")}
        />
        <Stat
          value={`${won}/${rewards.trophies.length}`}
          label={t("popsicle.rewards.stats.trophies")}
        />
      </div>

      {/* Trophies, hats, paintings and records: all in the Freezer. */}
      <div
        data-ui="card"
        className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line bg-surface px-4 py-3"
      >
        <p className="min-w-0 flex-1 basis-56 text-[13px] text-ink-2">
          {t("popsicle.rewards.inFreezer")}
        </p>
        <Button
          variant="primary"
          onClick={() => {
            invoke("popsicle_freezer_set_open", { open: true }).catch(() => {});
          }}
        >
          {t("popsicle.rewards.openFreezer")}
        </Button>
      </div>

      <SettingsGroup title={t("popsicle.settings.extras.group")}>
        <SettingContainer
          title={t("popsicle.settings.extras.buddySize.title")}
          description={t("popsicle.settings.extras.buddySize.description")}
          descriptionMode="inline"
          grouped
        >
          <Dropdown
            className="min-w-32"
            selectedValue={size}
            options={BUDDY_SIZES.map((s) => ({
              value: s,
              label: t(`popsicle.settings.extras.buddySize.${s}`),
            }))}
            onSelect={(v) => setSize(v as BuddySize)}
          />
        </SettingContainer>
        {/* The Freezer and Popsicle in it (freezer/useFreezerSize.ts). */}
        {(
          [
            ["freezerSize", roomSize, setRoomSize],
            ["freezerPopsicleSize", popSize, setPopSize],
          ] as const
        ).map(([id, value, set]) => (
          <SettingContainer
            key={id}
            title={t(`popsicle.settings.extras.${id}.title`)}
            description={t(`popsicle.settings.extras.${id}.description`)}
            descriptionMode="inline"
            grouped
          >
            <Dropdown
              className="min-w-32"
              selectedValue={value}
              options={FREEZER_SIZES.map((s) => ({
                value: s,
                label: t(`popsicle.settings.extras.buddySize.${s}`),
              }))}
              onSelect={(v) => set(v as FreezerSize)}
            />
          </SettingContainer>
        ))}
        <ToggleSwitch
          label={t("popsicle.settings.extras.intro.title")}
          description={t("popsicle.settings.extras.intro.description")}
          descriptionMode="inline"
          grouped
          checked={intro}
          onChange={setIntro}
        />
        <div className="flex justify-end px-4 pb-3">
          <Button
            variant="secondary"
            onClick={() => {
              invoke("popsicle_intro_replay").catch(() => {});
            }}
          >
            {t("popsicle.settings.extras.intro.replay")}
          </Button>
        </div>
        <ToggleSwitch
          label={t("popsicle.settings.extras.tips.title")}
          description={t("popsicle.settings.extras.tips.description")}
          descriptionMode="inline"
          grouped
          checked={tips}
          onChange={(enabled) => {
            setTips(enabled);
            invoke("popsicle_set_tips", { enabled }).catch(() => {});
          }}
        />
        <ToggleSwitch
          label={t("popsicle.settings.extras.buddyHelps.title")}
          description={t("popsicle.settings.extras.buddyHelps.description")}
          descriptionMode="inline"
          grouped
          checked={helps}
          onChange={setHelps}
        />
        <ToggleSwitch
          label={t("popsicle.settings.extras.seasonal")}
          description={t(
            seasonNow.hat
              ? "popsicle.settings.extras.seasonalNow"
              : "popsicle.settings.extras.seasonalHint",
          )}
          descriptionMode="inline"
          checked={extras.seasonal}
          onChange={(seasonal) => setExtras({ seasonal })}
          grouped
        />
        <ToggleSwitch
          label={t("popsicle.rewards.surprises.title")}
          description={t("popsicle.rewards.surprises.description")}
          descriptionMode="inline"
          checked={surprises}
          onChange={setSurprises}
          grouped
        />
        <ToggleSwitch
          label={t("popsicle.rewards.celebrate.title")}
          description={t("popsicle.rewards.celebrate.description")}
          descriptionMode="inline"
          checked={rewards.celebrate}
          onChange={(enabled) => {
            invoke("popsicle_set_rewards_celebrate", { enabled }).catch(
              () => {},
            );
          }}
          grouped
        />
      </SettingsGroup>
    </div>
  );
}
