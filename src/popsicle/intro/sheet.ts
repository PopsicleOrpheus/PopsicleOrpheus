import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  checkAccessibilityPermission,
  checkMicrophonePermission,
  requestAccessibilityPermission,
  requestMicrophonePermission,
} from "tauri-plugin-macos-permissions-api";
import i18n from "@/i18n";
import { commands, type LocalModelStatus, type ModelInfo } from "@/bindings";
import { useModelStore } from "@/stores/modelStore";
import { CURATED_ASR, picksFor } from "@/lib/models/catalog";
import { repoIdOf } from "@/lib/models/retired";
import { suggestedLanguages } from "@/lib/utils/languageSuggestions";
import {
  DEFAULT_BUTTONS,
  keysWithoutTextModel,
  saveButtons,
} from "@/popsicle/bar/buttons";
import { prefs } from "@/popsicle/prefs";

/*
 * What the opening asks, in a sheet of paper beside Popsicle (intro.rs,
 * TODO.md «Il primo minuto»): the first time, the languages and what to get
 * ready (the speech model, and the text model, on by default), then the two
 * permissions, then the wait for the speech model; later launches only the
 * permissions still missing. Everything said here is the promise of the app:
 * it all stays on the Mac.
 */

export type Needs = {
  firstRun: boolean;
  microphone: boolean;
  accessibility: boolean;
  ask: boolean;
};

/** What the sheet needs from the page around it (main.ts). */
export interface SheetHost {
  /** Puts the sheet beside Popsicle (or in the middle, without the film). */
  place: (sheet: HTMLElement) => void;
  /** What Popsicle does meanwhile. */
  pose: (pose: "talk" | "think" | "happy" | "cheer" | "worried" | null) => void;
  /** The sheet changed size or place: the window's clickable part too. */
  changed: () => void;
}

/** The old tour of the bar (bar/mascot.tsx): seen, so it never plays. */
const TOUR_KEY = "mascotTourSeen";
/** The guide on the bar plays after the opening (guide.rs). */
const GUIDE_KEY = "guidePending";
/** The bar's keys (bar/buttons.ts). */
const BUTTONS_KEY = "barButtons";
const t = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(`popsicle.intro.sheet.${key}`, opts);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const LOCK =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const MIC =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z M5 11a7 7 0 0 0 14 0 M12 18v3"/></svg>';
const TIDY =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9 M4 12h6 M4 17h9 M18 4l1 2.5 2.5 1-2.5 1L18 11l-1-2.5-2.5-1 2.5-1z"/></svg>';
const CURSOR =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l13 7-6 1.5L9.5 18z"/></svg>';

const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
  );

/** "2,2 GB", "530 MB", in the app's language. */
const size = (mb: number | null | undefined) => {
  if (!mb) return "";
  const lang = i18n.language;
  return mb >= 1000
    ? `${(mb / 1000).toLocaleString(lang, { maximumFractionDigits: 1 })} GB`
    : `${Math.round(mb)} MB`;
};

/** A language's own-language name, in the app's language. */
const languageName = (code: string) => {
  try {
    const name = new Intl.DisplayNames([i18n.language], {
      type: "language",
    }).of(code);
    return name ? name[0].toUpperCase() + name.slice(1) : code;
  } catch {
    return code;
  }
};

/** A language code without its region or script ("zh-Hans" → "zh"). */
const base = (code: string) => code.split(/[-_]/)[0].toLowerCase();

/** The speech models the app offers, by their catalog repository. */
function offeredSpeech(): Map<string, ModelInfo> {
  const byRepo = new Map<string, ModelInfo>();
  for (const info of useModelStore.getState().models) {
    const repo = repoIdOf(info);
    if (repo && !info.is_custom && !byRepo.has(repo)) byRepo.set(repo, info);
  }
  for (const repo of [...byRepo.keys()])
    if (!CURATED_ASR.some((m) => m.repository === repo)) byRepo.delete(repo);
  return byRepo;
}

/** An offered speech model, by its id. */
const offeredById = (id: string | null | undefined) =>
  id ? [...offeredSpeech().values()].find((i) => i.id === id) : undefined;

const covers = (info: ModelInfo, languages: string[]) =>
  !info.supported_languages.length ||
  languages.every((l) => info.supported_languages.includes(base(l)));

/** Which speech model these languages get, and what that takes. The one
 * picked in the sheet, if any and it hears them; else the one already
 * chosen stays, if it hears them; else one already on disk that does (the
 * welcome's pick first); a download only when none does. */
type SpeechPlan = { info?: ModelInfo; select: boolean; download: boolean };
function speechPlan(languages: string[], picked?: string | null): SpeechPlan {
  const { models, currentModel } = useModelStore.getState();
  const mine = offeredById(picked);
  if (mine && covers(mine, languages))
    return {
      info: mine,
      select: mine.id !== currentModel,
      download: !mine.is_downloaded,
    };
  const current = models.find((m) => m.id === currentModel);
  if (current?.is_downloaded && covers(current, languages))
    return { info: current, select: false, download: false };
  const byRepo = offeredSpeech();
  const picks = picksFor(languages, (m) => byRepo.has(m.repository)).map(
    (p) => byRepo.get(p.model.repository)!,
  );
  const onDisk = [...picks, ...byRepo.values()].find(
    (i) => i.is_downloaded && covers(i, languages),
  );
  if (onDisk)
    return {
      info: onDisk,
      select: onDisk.id !== currentModel,
      download: false,
    };
  const pick = picks[0];
  return { info: pick, select: !!pick, download: !!pick };
}

/** What the sheet offers for these languages, always in the same order
 * (picking one doesn't move the list): the catalog's picks (best, faster,
 * more accurate), the ones already on the Mac, then the others that hear
 * them, smallest first. */
type SpeechChoice = {
  info: ModelInfo;
  role?: "pick" | "faster" | "accurate";
};
function speechChoices(languages: string[]): SpeechChoice[] {
  const byRepo = offeredSpeech();
  const roles = new Map<string, SpeechChoice["role"]>();
  for (const p of picksFor(languages, (m) => byRepo.has(m.repository)))
    roles.set(byRepo.get(p.model.repository)!.id, p.role);
  const rank = (i: ModelInfo) =>
    roles.has(i.id)
      ? ["pick", "faster", "accurate"].indexOf(roles.get(i.id)!)
      : i.is_downloaded
        ? 3
        : 4;
  return [...byRepo.values()]
    .filter((i) => covers(i, languages))
    .sort((a, b) => rank(a) - rank(b) || a.size_mb - b.size_mb)
    .map((info) => ({ info, role: roles.get(info.id) }));
}

/** Every language an offered speech model hears, by name. */
function heardLanguages(): string[] {
  const all = new Set<string>();
  for (const info of offeredSpeech().values())
    for (const l of info.supported_languages) all.add(l);
  return [...all].sort((a, b) =>
    languageName(a).localeCompare(languageName(b), i18n.language),
  );
}

/** The sheet, its content replaced each step. */
function render(sheet: HTMLElement, host: SheetHost, html: string) {
  sheet.innerHTML = `<span class="tail"></span>${html}`;
  sheet.dataset.on = "true";
  host.place(sheet);
  host.changed();
}

/* ---------- the first time: hello, languages, what to get ready ---------- */

type Choices = {
  languages: string[];
  /** The speech model picked in the sheet (null: the one suggested). */
  speech: string | null;
  textModel: boolean;
  skipGuide: boolean;
};

/** The text model this Mac gets: the one already on, else the right one. */
const textModelOf = (llm: LocalModelStatus | null) =>
  llm?.models.find(
    (m) => m.id === (llm.enabled ? llm.model : llm.recommended),
  ) ?? null;

async function hello(sheet: HTMLElement, host: SheetHost): Promise<Choices> {
  const store = useModelStore.getState();
  await store.initialize().catch(() => {});
  await store.loadCurrentModel().catch(() => {});
  const llm = await invoke<LocalModelStatus>("popsicle_llm_status").catch(
    () => null,
  );
  const text = textModelOf(llm);
  const settings = await commands.getAppSettings().catch(() => null);
  const saved =
    (settings?.status === "ok" ? settings.data.spoken_languages : null) ?? [];
  // The ones already set (a second time), else the Mac's.
  const mine = [
    ...new Set((saved.length ? saved : suggestedLanguages()).map(base)),
  ];
  const heard = heardLanguages();
  const chosen = new Set(mine);
  let more = false;
  // The speech model: the one suggested for the languages, or picked.
  let speech: string | null = null;
  let models = false;
  let textModel = !!text;
  host.pose("talk");

  return new Promise((resolve) => {
    const chip = (code: string) =>
      `<button class="chip" data-l="${esc(code)}" aria-pressed="${chosen.has(code)}">${esc(languageName(code))}</button>`;
    const draw = () => {
      // Languages it doesn't hear: back to the one suggested.
      const picked = offeredById(speech);
      if (picked && !covers(picked, [...chosen])) speech = null;
      const plan = speechPlan([...chosen], speech);
      const choices = models ? speechChoices([...chosen]) : [];
      const choice = ({ info, role }: SpeechChoice) =>
        `<button class="pick" data-m="${esc(info.id)}" aria-pressed="${info.id === plan.info?.id}"><b>${esc(info.name)}</b><small>${[
          role ? t(`speechRole.${role}`) : "",
          info.is_downloaded ? t("speechHere") : size(info.size_mb),
        ]
          .filter(Boolean)
          .join(" · ")}</small></button>`;
      const others = heard.filter((l) => !mine.includes(l));
      render(
        sheet,
        host,
        `<h3>${t("title")}</h3>
        <p class="s-sub">${t("sub")}</p>
        <div class="private"><span class="lock">${LOCK}</span><span><b>${t("privateTitle")}</b><small>${t("privateText")}</small></span></div>
        <div class="s-label">${t("languagesLabel")}</div>
        <div class="chips">${mine.map(chip).join("")}${
          others.length
            ? `<button class="chip more" id="more" aria-expanded="${more}">${more ? t("fewerLanguages") : t("moreLanguages", { count: heard.length })}</button>`
            : ""
        }</div>
        ${more ? `<div class="chips all">${others.map(chip).join("")}</div>` : ""}
        <div class="s-tiny">${t("languagesHint")}</div>
        <div class="s-label">${t("prepareLabel")}</div>
        <div class="row"><span class="ic dark">${MIC}</span><span><b>${t("speechName")}</b><small>${
          plan.info
            ? `${esc(plan.info.name)} · ${plan.download ? size(plan.info.size_mb) : t("speechHere")}`
            : ""
        }</small></span><button class="link" id="models" aria-expanded="${models}">${models ? t("speechDone") : t("speechChange")}</button></div>
        ${choices.length ? `<div class="picks">${choices.map(choice).join("")}</div>` : ""}
        ${
          text
            ? `<div class="row"><span class="ic dark">${TIDY}</span><span><b>${t("textName")}</b><small>${
                text.downloaded
                  ? t("textOnDisk")
                  : t("textDetail", { size: size(text.sizeMb) })
              }</small></span><button class="sw" role="switch" id="swText" aria-checked="${textModel}" aria-label="${t("textSwitch")}"></button></div>`
            : ""
        }
        <div class="actions"><button class="link" id="skipGuide">${t("skipGuide")}</button><button class="primary" id="go">${t("go")}</button></div>`,
      );
      sheet
        .querySelectorAll<HTMLButtonElement>(".chip[data-l]")
        .forEach((b) => {
          b.onclick = () => {
            const code = b.dataset.l!;
            // Never none: at least one language to listen for.
            if (chosen.has(code) && chosen.size === 1) return;
            if (chosen.has(code)) chosen.delete(code);
            else chosen.add(code);
            draw();
          };
        });
      const moreKey = sheet.querySelector<HTMLButtonElement>("#more");
      if (moreKey)
        moreKey.onclick = () => {
          more = !more;
          draw();
        };
      sheet.querySelector<HTMLButtonElement>("#models")!.onclick = () => {
        models = !models;
        draw();
      };
      sheet.querySelectorAll<HTMLButtonElement>(".pick").forEach((b) => {
        b.onclick = () => {
          speech = b.dataset.m!;
          draw();
        };
      });
      const sw = sheet.querySelector<HTMLButtonElement>("#swText");
      if (sw)
        sw.onclick = () => {
          textModel = !textModel;
          sw.setAttribute("aria-checked", String(textModel));
        };
      const done = (skipGuide: boolean) =>
        resolve({ languages: [...chosen], speech, textModel, skipGuide });
      sheet.querySelector<HTMLButtonElement>("#go")!.onclick = () =>
        done(false);
      sheet.querySelector<HTMLButtonElement>("#skipGuide")!.onclick = () =>
        done(true);
    };
    draw();
  });
}

/** Saves the choices and gets the models: null when the speech model is
 * already there (nothing to wait for), else what resolves once it's on
 * disk and chosen (false if the download stopped). */
async function getReady(
  choices: Choices,
): Promise<(() => Promise<boolean>) | null> {
  await commands
    .changeSpokenLanguagesSetting(choices.languages)
    .catch(() => {});
  // The guide teaches holding the shortcut and tapping it.
  await commands
    .changeShortcutActivationSetting("hold_or_toggle")
    .catch(() => {});
  // The old tour of the bar never: the guide on the bar takes its place
  // (guide.rs), after the opening, unless "I already know Popsicle".
  const store = await prefs().catch(() => null);
  await store?.set(TOUR_KEY, true).catch(() => {});
  await store?.set(GUIDE_KEY, !choices.skipGuide).catch(() => {});
  // The bar's keys, the first time: the text ones only with something to
  // do them (a bar set up already stays as it is).
  if (!(await store?.has(BUTTONS_KEY).catch(() => true))) {
    const ai = choices.textModel
      ? false
      : await commands.checkAppleIntelligenceAvailable().catch(() => false);
    await saveButtons(
      choices.textModel ? DEFAULT_BUTTONS : keysWithoutTextModel(ai),
    ).catch(() => {});
  }
  const llm = await invoke<LocalModelStatus>("popsicle_llm_status").catch(
    () => null,
  );
  const text = textModelOf(llm);
  if (llm && text && choices.textModel) {
    if (!llm.enabled || llm.model !== text.id)
      await invoke("popsicle_llm_set", { enabled: true, model: text.id }).catch(
        () => {},
      );
    // It finishes on its own, after the opening if need be.
    if (!text.downloaded)
      invoke("popsicle_llm_download", { id: text.id }).catch(() => {});
  } else if (llm?.enabled && !choices.textModel) {
    await invoke("popsicle_llm_set", { enabled: false, model: null }).catch(
      () => {},
    );
  }
  const plan = speechPlan(choices.languages, choices.speech);
  const models = useModelStore.getState();
  if (!plan.info || !plan.download) {
    // Already on disk: chosen now if it isn't, nothing to wait for.
    if (plan.info && plan.select) void models.selectModel(plan.info.id);
    return null;
  }
  const info = plan.info;
  const fetch = async () => {
    if (!(await models.downloadModel(info.id))) return false;
    await models.selectModel(info.id);
    return true;
  };
  let current = fetch();
  // Asked again after a stop: a fresh try (resuming where it stopped).
  return async () => {
    if (await current) return true;
    current = fetch();
    return current;
  };
}

/* ---------- the permissions ---------- */

async function permissions(
  sheet: HTMLElement,
  host: SheetHost,
  firstRun: boolean,
): Promise<void> {
  let [ax, mic] = await Promise.all([
    checkAccessibilityPermission().catch(() => false),
    checkMicrophonePermission().catch(() => false),
  ]);
  if (ax && mic) return;
  let micAsked = false;
  let axAskedAt = 0;
  host.pose("think");

  const draw = () => {
    const missing = Number(!mic) + Number(!ax);
    const both = firstRun || missing === 2;
    render(
      sheet,
      host,
      `<h3>${both ? t("permTitle") : t("permTitleOne")}</h3>
      <p class="s-sub">${firstRun ? t("permSub") : t("permSubAgain")}</p>
      <div class="row${mic ? " ok" : ""}"><span class="ic">${MIC}</span><span><b>${t("micName")}</b><small>${t("micWhy")}</small></span>${
        mic
          ? `<span class="done">✓ ${t("granted")}</span>`
          : `<button class="small" id="askMic">${t("allow")}</button>`
      }</div>
      <div class="row${ax ? " ok" : ""}"><span class="ic">${CURSOR}</span><span><b>${t("axName")}</b><small>${t("axWhy")}</small></span>${
        ax
          ? `<span class="done">✓ ${t("granted")}</span>`
          : `<button class="small" id="askAx">${t("openSettings")}</button>`
      }</div>
      ${axAskedAt && !ax ? `<div class="s-tiny strong">${t("axWaiting")}</div>` : ""}
      ${axAskedAt && !ax && Date.now() - axAskedAt > 25_000 ? `<div class="s-tiny">${i18n.t("onboarding.permissions.stuck")}</div>` : ""}
      ${firstRun ? `<div class="s-tiny">${t("downloading")}</div>` : ""}`,
    );
    const askMic = sheet.querySelector<HTMLButtonElement>("#askMic");
    if (askMic)
      askMic.onclick = async () => {
        // macOS asks once; after a no, only System Settings can allow it.
        if (micAsked)
          await commands.openMicrophonePrivacySettings().catch(() => {});
        else await requestMicrophonePermission().catch(() => {});
        micAsked = true;
      };
    const askAx = sheet.querySelector<HTMLButtonElement>("#askAx");
    if (askAx)
      askAx.onclick = async () => {
        await requestAccessibilityPermission().catch(() => {});
        axAskedAt = Date.now();
        draw();
      };
  };
  draw();

  // Granted in the prompt or straight in System Settings: noticed either
  // way, every second.
  let stuckShown = false;
  while (!(ax && mic)) {
    await sleep(1000);
    const [a, m] = await Promise.all([
      checkAccessibilityPermission().catch(() => ax),
      checkMicrophonePermission().catch(() => mic),
    ]);
    const changed = a !== ax || m !== mic;
    if (a && !ax) {
      // The shortcut and pasting need it: on now, no relaunch.
      await Promise.all([
        commands.initializeEnigo(),
        commands.initializeShortcuts(),
      ]).catch(() => {});
    }
    ax = a;
    mic = m;
    const stuck = !!axAskedAt && !ax && Date.now() - axAskedAt > 25_000;
    if (changed || (stuck && !stuckShown)) {
      stuckShown = stuck;
      if (changed) host.pose(ax && mic ? "cheer" : "happy");
      draw();
      if (changed && !(ax && mic)) setTimeout(() => host.pose("think"), 1300);
    }
  }
  await sleep(1300);
}

/* ---------- the wait for the speech model ---------- */

async function waitForModels(
  sheet: HTMLElement,
  host: SheetHost,
  speechDone: () => Promise<boolean>,
  textOn: boolean,
): Promise<void> {
  let speechOk: boolean | null = null;
  let textPct = 0;
  const off = await listen<{ downloaded_mb: number; total_mb: number }>(
    "popsicle-llm-progress",
    (e) => {
      if (e.payload.total_mb > 0)
        textPct = Math.max(
          textPct,
          Math.round((e.payload.downloaded_mb / e.payload.total_mb) * 100),
        );
    },
  ).catch(() => null);
  // The text model started downloading at «Let's go», before the
  // permissions: it may be done already, with no progress left to hear.
  const textCheck = async () => {
    const llm = await invoke<LocalModelStatus>("popsicle_llm_status").catch(
      () => null,
    );
    if (textModelOf(llm)?.downloaded) textPct = 100;
  };
  void textCheck();
  // A finished download leaves the list of downloads: then it's 100%, not 0.
  let speechSeen = 0;
  let speechFinished = false;
  const speechPct = () => {
    if (speechFinished) return 100;
    const progress = Object.values(useModelStore.getState().downloadProgress);
    if (!progress.length) return speechSeen > 0 ? 100 : 0;
    speechSeen = Math.max(speechSeen, Math.round(progress[0].percentage));
    return speechSeen;
  };
  host.pose("think");
  const draw = () => {
    render(
      sheet,
      host,
      `<h3>${t("prepTitle")}</h3>
      <p class="s-sub">${t("prepSub")}</p>
      <div class="prog-row"><span>${t("prepSpeech")}</span><span>${speechPct()}%</span><div class="prog"><i style="width:${speechPct()}%"></i></div></div>
      ${textOn ? `<div class="prog-row"><span>${t("prepText")}</span><span>${textPct}%</span><div class="prog"><i style="width:${textPct}%"></i></div></div><div class="s-tiny">${t("prepTextLater")}</div>` : ""}
      ${
        speechOk === false
          ? `<div class="s-tiny strong">${t("prepFailed")}</div><div class="actions end"><button class="primary" id="retry">${t("retry")}</button></div>`
          : ""
      }
      <div class="private small"><span class="lock">${LOCK}</span><span><small>${t("privateTitle")}</small></span></div>`,
    );
    const retry = sheet.querySelector<HTMLButtonElement>("#retry");
    if (retry)
      retry.onclick = () => {
        speechOk = null;
        draw();
        void attempt();
      };
  };
  let done = false;
  const attempt = async () => {
    const ok = await speechDone();
    if (ok) done = speechFinished = true;
    else {
      // Stopped: not 100%. A retry resumes and reports again.
      speechOk = false;
      speechSeen = 0;
    }
    draw();
  };
  draw();
  void attempt();
  for (let tick = 1; !done; tick++) {
    await sleep(400);
    if (textOn && textPct < 100 && tick % 5 === 0) await textCheck();
    if (speechOk !== false) draw();
  }
  off?.();
}

/* ---------- all of it ---------- */

/** Asks what's needed; resolves once Popsicle may become the bar. */
export async function askWhatsNeeded(
  needs: Needs,
  sheet: HTMLElement,
  host: SheetHost,
): Promise<void> {
  let speechDone: (() => Promise<boolean>) | null = null;
  let textOn = false;
  if (needs.firstRun) {
    const choices = await hello(sheet, host);
    textOn = choices.textModel;
    speechDone = await getReady(choices);
  }
  for (;;) {
    await permissions(sheet, host, needs.firstRun);
    if (speechDone) await waitForModels(sheet, host, speechDone, textOn);
    // Rust has the last word on the permissions (and marks the welcome done).
    if (await invoke<boolean>("popsicle_intro_onboarded").catch(() => false))
      break;
    await sleep(1000);
  }
  if (needs.firstRun)
    // As the old welcome did by default: Popsicle at login.
    await commands.changeAutostartSetting(true).catch(() => {});
  sheet.dataset.on = "false";
  host.changed();
}
