import { NOTE_DAYS } from "@/popsicle/note/store";
import { useModelStore } from "@/stores/modelStore";

/*
 * Search in Settings (the field over the sidebar, ⌘F): every setting by its
 * title as the page shows it (an i18n key, so it follows the language), the
 * place it lives ("section/tab", components/Sidebar.tsx) and, for some,
 * other words that find it ("airpods" finds the microphone). Picking one
 * opens its page and lights up its row (`flashSetting`).
 *
 * A setting added to a page should get a line here too.
 */

/** Other words that find a setting, under `popsicle.search.words`. */
type Words =
  | "tips"
  | "languages"
  | "microphone"
  | "sounds"
  | "words"
  | "paste"
  | "wake"
  | "voiceEnd"
  | "style"
  | "theme"
  | "rewards"
  | "ai"
  | "startup"
  | "models"
  | "shortcuts"
  | "history"
  | "calls"
  | "technical";

export interface SearchEntry {
  /** The title, as an i18n key: what the page shows, and what lights up. */
  title: string;
  /** "section/tab" (or an old name): where it lives. */
  place: string;
  words?: Words;
  /** What the title needs filled in, as the page fills it. */
  vars?: Record<string, unknown>;
  /** Shown only with some settings (the experimental switch, debug mode). */
  when?: (settings: any) => boolean;
}

const experimental = (s: any) => Boolean(s?.experimental_enabled);

/** What the chosen speech model can do: some rows show only for it
 * (ModelSettingsCard). */
const model = () => {
  const { currentModel, models } = useModelStore.getState();
  return models.find((m) => m.id === currentModel);
};
const modelPicksLanguage = () => Boolean(model()?.supports_language_selection);
const modelTranslates = () => Boolean(model()?.supports_translation);

const SHORTCUTS = [
  "transcribe",
  "cancel",
  "popsicle_pause_recording",
  "popsicle_paste_last",
  "popsicle_mode_bullets",
  "popsicle_mode_map",
  "popsicle_mode_clean",
  "popsicle_mode_summary",
  "popsicle_mode_translate",
  "popsicle_toggle_notepad",
  "popsicle_toggle_bar",
  "popsicle_reset_bar",
  "popsicle_open_settings",
];

const BAR_KEYS = [
  "bullets",
  "map",
  "clean",
  "summary",
  "translate",
  "call",
  "history",
  "folder",
  "settings",
  "freezer",
];

const COLORS = [
  "barColor",
  "buttonColor",
  "iconColor",
  "mascotColor",
  "mascotBackground",
];

export const SEARCH_INDEX: SearchEntry[] = [
  // Dictate → Voice
  {
    title: "settings.general.preferredLanguages.title",
    place: "dictate/voice",
    words: "languages",
  },
  {
    title: "settings.advanced.languageDetection.title",
    place: "dictate/voice",
    words: "languages",
    when: experimental,
  },
  {
    title: "settings.general.language.title",
    place: "dictate/voice",
    words: "languages",
    when: modelPicksLanguage,
  },
  {
    title: "settings.advanced.translateToEnglish.label",
    place: "dictate/voice",
    words: "languages",
    when: modelTranslates,
  },
  {
    title: "settings.sound.microphone.title",
    place: "dictate/voice",
    words: "microphone",
  },
  {
    title: "settings.debug.muteWhileRecording.label",
    place: "dictate/voice",
    words: "sounds",
  },
  {
    title: "settings.advanced.airpodsMode.label",
    place: "dictate/voice",
    words: "microphone",
    when: experimental,
  },
  {
    title: "settings.sound.audioFeedback.label",
    place: "dictate/voice",
    words: "sounds",
  },
  {
    title: "settings.sound.outputDevice.title",
    place: "dictate/voice",
    words: "sounds",
  },
  {
    title: "settings.sound.volume.title",
    place: "dictate/voice",
    words: "sounds",
  },
  {
    title: "settings.advanced.customWords.title",
    place: "dictate/voice",
    words: "words",
  },
  {
    title: "popsicle.settings.anglicisms.title",
    place: "dictate/voice",
    words: "words",
  },
  {
    title: "settings.advanced.fillerWordRemoval.title",
    place: "dictate/voice",
    words: "words",
  },
  // Dictate → Voice commands
  { title: "popsicle.voice.commands.title", place: "dictate/commands" },
  {
    title: "popsicle.voice.end.title",
    place: "dictate/commands",
    words: "voiceEnd",
  },
  {
    title: "popsicle.voice.wake.title",
    place: "dictate/commands",
    words: "wake",
  },
  // Dictate → Pasting
  {
    title: "settings.advanced.pasteMethod.title",
    place: "dictate/paste",
    words: "paste",
  },
  {
    title: "settings.advanced.typingTool.title",
    place: "dictate/paste",
    words: "paste",
  },
  {
    title: "settings.advanced.clipboardHandling.title",
    place: "dictate/paste",
    words: "paste",
  },
  {
    title: "settings.advanced.autoSubmit.title",
    place: "dictate/paste",
    words: "paste",
  },
  {
    title: "settings.debug.appendTrailingSpace.label",
    place: "dictate/paste",
    words: "paste",
  },
  // Bar and look → Bar
  {
    title: "popsicle.settings.style.title",
    place: "look/bar",
    words: "style",
  },
  { title: "popsicle.settings.micFace.title", place: "look/bar" },
  {
    title: "popsicle.settings.depth.title",
    place: "look/bar",
    words: "style",
  },
  {
    title: "popsicle.settings.noteFollowsBar.title",
    place: "look/bar",
    words: "style",
  },
  { title: "popsicle.settings.noteText.title", place: "look/bar" },
  { title: "popsicle.settings.noteHeight.title", place: "look/bar" },
  {
    title: "popsicle.settings.settingsFollowBar.title",
    place: "look/bar",
    words: "style",
  },
  { title: "popsicle.settings.pillStyle.title", place: "look/bar" },
  { title: "settings.advanced.overlay.style.title", place: "look/bar" },
  { title: "popsicle.settings.moods.title", place: "look/bar" },
  { title: "popsicle.settings.tour.title", place: "look/bar" },
  ...COLORS.map((key) => ({
    title: `popsicle.settings.colors.${key}`,
    place: "look/bar",
  })),
  { title: "popsicle.settings.resetColors.title", place: "look/bar" },
  { title: "popsicle.settings.size.title", place: "look/bar" },
  {
    title: "popsicle.settings.sound.title",
    place: "look/bar",
    words: "sounds",
  },
  { title: "popsicle.settings.focus.title", place: "look/bar" },
  { title: "popsicle.settings.position.title", place: "look/bar" },
  // Bar and look → Buttons
  ...BAR_KEYS.map((key) => ({
    title: `popsicle.buttons.items.${key}.name`,
    place: "look/buttons",
  })),
  { title: "popsicle.bar.tone", place: "look/buttons" },
  { title: "popsicle.buttons.translateTo", place: "look/buttons" },
  // Bar and look → Colors, Mascot
  {
    title: "popsicle.appearance.logo.title",
    place: "look/colors",
    words: "theme",
  },
  { title: "popsicle.appearance.mode", place: "look/colors", words: "theme" },
  {
    title: "popsicle.rewards.openFreezer",
    place: "look/mascot",
    words: "rewards",
  },
  {
    title: "popsicle.settings.extras.tips.title",
    place: "look/mascot",
    words: "tips",
  },
  {
    title: "popsicle.settings.extras.seasonal",
    place: "look/mascot",
    words: "rewards",
  },
  {
    title: "popsicle.rewards.surprises.title",
    place: "look/mascot",
    words: "rewards",
  },
  {
    title: "popsicle.rewards.celebrate.title",
    place: "look/mascot",
    words: "rewards",
  },
  {
    title: "popsicle.settings.extras.buddySize.title",
    place: "look/mascot",
    words: "rewards",
  },
  {
    title: "popsicle.settings.extras.freezerSize.title",
    place: "look/mascot",
    words: "rewards",
  },
  {
    title: "popsicle.settings.extras.freezerPopsicleSize.title",
    place: "look/mascot",
    words: "rewards",
  },
  {
    title: "popsicle.settings.extras.buddyHelps.title",
    place: "look/mascot",
    words: "rewards",
  },
  { title: "popsicle.settings.extras.intro.title", place: "look/mascot" },
  { title: "popsicle.settings.extras.intro.replay", place: "look/mascot" },
  // Clean text
  {
    title: "popsicle.localModel.switch.title",
    place: "text/model",
    words: "ai",
  },
  { title: "popsicle.localModel.choose", place: "text/model", words: "ai" },
  { title: "popsicle.prompts.title", place: "text/prompts", words: "ai" },
  {
    title: "settings.debug.postProcessingToggle.label",
    place: "text/service",
    words: "ai",
    when: experimental,
  },
  // Archive
  {
    title: "settings.debug.historyLimit.title",
    place: "archive/history",
    words: "history",
  },
  {
    title: "settings.debug.recordingRetention.title",
    place: "archive/history",
    words: "history",
  },
  {
    title: "popsicle.savedNotes.cleanup.auto.title",
    place: "archive/notes",
    vars: { count: NOTE_DAYS },
  },
  { title: "popsicle.savedNotes.cleanup.deleteAll", place: "archive/notes" },
  {
    title: "popsicle.calls.detect.title",
    place: "archive/calls",
    words: "calls",
  },
  {
    title: "popsicle.calls.how.title",
    place: "archive/calls",
    words: "calls",
  },
  // Voice models
  { title: "sidebar.models", place: "models", words: "models" },
  // System → General
  {
    title: "settings.advanced.autostart.label",
    place: "system/general",
    words: "startup",
  },
  {
    title: "settings.advanced.startHidden.label",
    place: "system/general",
    words: "startup",
  },
  { title: "settings.advanced.showTrayIcon.label", place: "system/general" },
  {
    title: "settings.advanced.modelUnload.title",
    place: "system/general",
    words: "technical",
  },
  {
    title: "settings.advanced.voiceActivityDetection.title",
    place: "system/general",
    words: "technical",
  },
  {
    title: "settings.advanced.longFormChunking.title",
    place: "system/general",
    words: "technical",
  },
  {
    title: "settings.advanced.experimentalToggle.label",
    place: "system/general",
    words: "technical",
  },
  {
    title: "settings.debug.keyboardImplementation.title",
    place: "system/general",
    words: "technical",
    when: experimental,
  },
  {
    title: "settings.advanced.acceleration.transcribe.title",
    place: "system/general",
    words: "technical",
    when: experimental,
  },
  {
    title: "settings.advanced.lazyStreamClose.label",
    place: "system/general",
    words: "technical",
    when: experimental,
  },
  {
    title: "settings.advanced.vadBackend.title",
    place: "system/general",
    words: "technical",
    when: experimental,
  },
  // System → Shortcuts
  ...SHORTCUTS.map((id) => ({
    title: `popsicle.shortcuts.items.${id}.name`,
    place: "system/shortcuts",
    words: "shortcuts" as const,
  })),
  {
    title: "popsicle.shortcuts.activation.title",
    place: "system/shortcuts",
    words: "shortcuts",
  },
  // System → About
  { title: "appLanguage.title", place: "system/about", words: "languages" },
  { title: "settings.about.version.title", place: "system/about" },
  { title: "settings.about.whatsNewUpdates.label", place: "system/about" },
  { title: "popsicle.welcomeAgain.title", place: "system/about" },
  { title: "settings.about.appDataDirectory.title", place: "system/about" },
];

/** Lowercase, without accents: "Più" finds "piu". */
export const fold = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Lights up the row whose title is `title` on the page now open (opening a
 * folded group first if it's in there), and scrolls to it. Tries for a
 * moment: the page may still be loading.
 */
export function flashSetting(title: string, tries = 12) {
  const page = document.querySelector<HTMLElement>("[data-settings-page]");
  if (!page) return;
  const want = fold(title.trim());
  const found = Array.from(
    page.querySelectorAll<HTMLElement>("h2, h3, span, label, p, div, button"),
  ).find(
    (el) =>
      el.childElementCount === 0 && fold(el.textContent?.trim() ?? "") === want,
  );
  if (!found) {
    // Behind a fold ("Technical options"): open it, then look again.
    page
      .querySelectorAll<HTMLElement>('[data-fold][aria-expanded="false"]')
      .forEach((fold) => fold.click());
    if (tries > 0) window.setTimeout(() => flashSetting(title, tries - 1), 120);
    return;
  }
  // The whole row: the child of a card's list, or the nearest block.
  let row: HTMLElement = found;
  while (
    row.parentElement &&
    row.parentElement !== page &&
    !row.parentElement.classList.contains("divide-y")
  ) {
    row = row.parentElement;
  }
  if (!row.parentElement?.classList.contains("divide-y")) row = found;
  row.scrollIntoView({ block: "center", behavior: "smooth" });
  row.removeAttribute("data-flash");
  // Restarted, if it was already lit.
  void row.offsetWidth;
  row.setAttribute("data-flash", "");
  window.setTimeout(() => row.removeAttribute("data-flash"), 1900);
}
