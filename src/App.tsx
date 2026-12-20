import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { platform } from "@tauri-apps/plugin-os";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";
import SecureInputWarning from "./components/SecureInputWarning";
import Footer from "./components/footer";
import { OnboardingFlow } from "./components/onboarding/OnboardingFlow";
import ModelMigration from "./components/onboarding/ModelMigration";
import {
  ReplaceModel,
  ReturningPermissions,
} from "./components/onboarding/StandaloneScreens";
import {
  clearOnboardingProgress,
  type OnboardingStep as OnboardingPreviewStep,
} from "./components/onboarding/onboardingStore";
import { DebugSettings, ModelsSettings } from "./components/settings";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { FileDropOverlay } from "./components/FileDropOverlay";
import { PREVIEW_ONBOARDING_EVENT } from "@/popsicle/settings/WelcomeAgain";
import { useBrandSync } from "@/popsicle/brand/useBrand";
import { useBarLook } from "@/popsicle/settings/barLook";
import { useSettingsSounds } from "@/popsicle/settings/sounds";
import { SettingsFrame, useSettingsFrame } from "@/popsicle/settings/frame";
import { SectionKeys } from "@/popsicle/settings/SectionKeys";
import { SectionBoundary } from "@/popsicle/settings/SectionBoundary";
import {
  SectionHeader,
  FIRST_PLACE,
  currentTab,
  parsePlace,
  SEARCH_FIELD_ID,
  type SettingsPlace,
} from "./components/Sidebar";
import {
  SearchResults,
  useSearchHits,
  type SearchHit,
} from "@/popsicle/settings/SettingsSearch";
import { flashSetting } from "@/popsicle/settings/search";
import { WhatsNewGate } from "./components/whats-new";
import { useSettings } from "./hooks/useSettings";
import { useSettingsStore } from "./stores/settingsStore";
import { commands } from "@/bindings";
import { deleteRetiredModel } from "@/lib/models/retired";
import { NoticePanel } from "@/components/notices/NoticePanel";
import { getLanguageDirection, initializeRTL } from "@/lib/utils/rtl";

// flow is first-run onboarding; the rest are single screens for returning users.
type OnboardingStep =
  | "flow"
  | "permissions"
  | "migration"
  | "replaceModel"
  | "done";

const renderSettingsContent = (
  place: SettingsPlace,
  settings: unknown,
  onPreviewOnboarding: (step: OnboardingPreviewStep) => void,
  onRunOnboarding: () => void,
  onRunModelMigration: () => void,
  go: (where: string) => void,
) => {
  if (place.section === "models") {
    return <ModelsSettings onChangeLanguages={() => go("dictate/voice")} />;
  }
  const tab = currentTab(place, settings);
  if (tab?.id === "debug") {
    return (
      <DebugSettings
        onPreviewOnboarding={onPreviewOnboarding}
        onRunOnboarding={onRunOnboarding}
        onRunModelMigration={onRunModelMigration}
      />
    );
  }
  const ActiveComponent = tab?.component;
  return ActiveComponent ? <ActiveComponent /> : null;
};

function App() {
  const { t, i18n } = useTranslation();
  // Popsicle: the look chosen in Settings → Appearance (colors, Dock icon).
  useBrandSync({ dock: true });
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep | null>(
    null,
  );
  const [onboardingPreview, setOnboardingPreview] =
    useState<OnboardingPreviewStep | null>(null);
  // Out of the gear, over the bar: one slab with it.
  const frame = useSettingsFrame();
  // Settings take the bar's style and colors (not the welcome screens);
  // on the bar, its colors on paper.
  useBarLook(
    onboardingStep === "done" && onboardingPreview === null,
    frame !== null,
  );
  useSettingsSounds(onboardingStep === "done" && onboardingPreview === null);
  // Set when a returning user's selected model is a retired (ONNX) model that
  // is still on disk: they must update it before the app can transcribe.
  const [migrationModelId, setMigrationModelId] = useState<string | null>(null);
  // Popsicle: a section and one of its tabs (components/Sidebar.tsx).
  const [place, setPlace] = useState<SettingsPlace>(FIRST_PLACE);
  // "archive/history", "archive", or an old name like "history".
  const go = useCallback(
    (where: string) => setPlace(parsePlace(where).place),
    [],
  );
  const showHistory = useCallback(() => go("archive/history"), [go]);
  // Popsicle: the search over the sidebar; while it has words, the hits
  // take the page's place.
  const [query, setQuery] = useState("");
  const searching = query.trim().length > 0;
  const hits = useSearchHits(query);
  const pick = useCallback((hit: SearchHit) => {
    setQuery("");
    setPlace(parsePlace(hit.place).place);
    // On the page, once it's drawn: its row lights up.
    if (hit.title) {
      const title = hit.title;
      window.setTimeout(() => flashSetting(title), 120);
    }
  }, []);
  const sectionKeys = (framed: boolean, paper = false) => (
    <SectionKeys
      framed={framed}
      paper={paper}
      active={searching ? null : place.section}
      onSection={(section) => {
        setQuery("");
        setPlace({ section, tab: "" });
      }}
      query={query}
      onQueryChange={setQuery}
      onQuerySubmit={() => {
        if (hits[0]) pick(hits[0]);
      }}
    />
  );
  // ⌘F (Ctrl+F) goes to the search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        const field = document.getElementById(SEARCH_FIELD_ID);
        if (field) {
          e.preventDefault();
          (field as HTMLInputElement).focus();
          (field as HTMLInputElement).select();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const { settings, updateSetting } = useSettings();
  const direction = getLanguageDirection(i18n.language);
  const refreshAudioDevices = useSettingsStore(
    (state) => state.refreshAudioDevices,
  );
  const refreshOutputDevices = useSettingsStore(
    (state) => state.refreshOutputDevices,
  );
  const hasCompletedPostOnboardingInit = useRef(false);
  // Popsicle: permissions given again with a model to update: the bar
  // waits, hidden, for the update screen to end too (popsicle/intro.rs).
  const barWaitsForUpdate = useRef(false);
  const settingsScrollRef = useRef<HTMLDivElement>(null);
  // Reset the scroll position whenever the active section changes.
  useLayoutEffect(() => {
    settingsScrollRef.current?.scrollTo({ top: 0 });
  }, [place, searching]);

  // Settings → About → "See the welcome again": onboarding as a preview.
  useEffect(() => {
    const show = () => setOnboardingPreview("language");
    window.addEventListener(PREVIEW_ONBOARDING_EVENT, show);
    return () => window.removeEventListener(PREVIEW_ONBOARDING_EVENT, show);
  }, []);

  // The Popsicle bar opens this window on a given section (e.g. history),
  // optionally on one setting in it: "dictate#popsicle-words" (an id) or
  // "dictate/voice#~Microphone" (a row, by its title, lit up).
  useEffect(() => {
    const unlisten = listen<string>("popsicle-show-section", (event) => {
      const { place: next, anchor } = parsePlace(event.payload);
      setQuery("");
      setPlace(next);
      if (anchor?.startsWith("~")) {
        // "~<title>": that setting's row lights up (search.ts).
        const title = decodeURIComponent(anchor.slice(1));
        window.setTimeout(() => flashSetting(title), 150);
      } else if (anchor) {
        // After the section is drawn and its scroll reset.
        window.setTimeout(() => {
          document
            .getElementById(anchor)
            ?.scrollIntoView({ block: "center", behavior: "smooth" });
        }, 150);
      }
    });
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  // A hidden page may not get to the event before the window shows: the
  // section asked for also waits in Rust, taken once the page shows.
  useEffect(() => {
    const take = () => {
      invoke<string | null>("popsicle_take_section")
        .then((section) => {
          if (section) {
            setQuery("");
            setPlace(parsePlace(section).place);
          }
        })
        .catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") take();
    };
    take();
    window.addEventListener("focus", take);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", take);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    checkOnboardingStatus();
  }, []);

  // Popsicle: the welcome done in the opening's sheet (popsicle/intro.rs):
  // this window shows Settings from now on, not the old welcome.
  useEffect(() => {
    const off = listen("popsicle-onboarded", () => {
      checkOnboardingStatus();
    });
    return () => {
      off.then((f) => f());
    };
  }, []);

  // Initialize RTL direction when language changes
  useEffect(() => {
    initializeRTL(i18n.language);
  }, [i18n.language]);

  // Initialize Enigo, shortcuts, and refresh audio devices when main app loads
  useEffect(() => {
    if (onboardingStep === "done" && !hasCompletedPostOnboardingInit.current) {
      hasCompletedPostOnboardingInit.current = true;
      Promise.all([
        commands.initializeEnigo(),
        commands.initializeShortcuts(),
      ]).catch((e) => {
        console.warn("Failed to initialize:", e);
      });
      refreshAudioDevices();
      refreshOutputDevices();
    }
  }, [onboardingStep, refreshAudioDevices, refreshOutputDevices]);

  // Handle keyboard shortcuts for debug mode toggle
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Check for Ctrl+Shift+D (Windows/Linux) or Cmd+Shift+D (macOS)
      const isDebugShortcut =
        event.shiftKey &&
        event.key.toLowerCase() === "d" &&
        (event.ctrlKey || event.metaKey);

      if (isDebugShortcut) {
        event.preventDefault();
        const currentDebugMode = settings?.debug_mode ?? false;
        updateSetting("debug_mode", !currentDebugMode);
      }
    };

    // Add event listener when component mounts
    document.addEventListener("keydown", handleKeyDown);

    // Cleanup event listener when component unmounts
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [settings?.debug_mode, updateSetting]);

  // Popsicle: the welcome (or the permissions asked again at launch) is
  // over: the window goes and the opening plays, ending in the bar
  // (popsicle/intro.rs). The bar is what Popsicle is; Settings stay a click
  // away on its gear.
  const welcomeOver = () => {
    if (platform() !== "macos") return;
    invoke("popsicle_intro_welcome").catch(() => {});
  };

  const revealMainWindowForPermissions = async () => {
    try {
      await commands.showMainWindowCommand();
    } catch (e) {
      console.warn("Failed to show main window for permission onboarding:", e);
    }
  };

  const getMigrationModelId = async (
    selectedModel: string,
  ): Promise<string | null> => {
    const retired = await commands.getRetiredModels();
    return retired.some((m) => m.id === selectedModel) ? selectedModel : null;
  };

  // Returning users land in the app unless their model needs updating. The
  // window may start hidden, so bring it forward for the update screen.
  const finishReturningUser = async (retiredModelId: string | null) => {
    if (retiredModelId) {
      await revealMainWindowForPermissions();
      setOnboardingStep("migration");
    } else {
      setOnboardingStep("done");
    }
  };

  const checkOnboardingStatus = async () => {
    try {
      const settingsResult = await commands.getAppSettings();
      const hasCompletedOnboarding =
        settingsResult.status === "ok" &&
        settingsResult.data.onboarding_completed === true;
      const currentPlatform = platform();

      if (hasCompletedOnboarding) {
        // Returning user - check if they need to grant permissions first
        const retiredModelId = await getMigrationModelId(
          settingsResult.data.selected_model ?? "",
        );
        setMigrationModelId(retiredModelId);

        // Popsicle: on macOS a permission missing at launch is asked by the
        // opening, beside Popsicle (popsicle/intro.rs), not by this window.

        if (currentPlatform === "windows") {
          try {
            const microphoneStatus =
              await commands.getWindowsMicrophonePermissionStatus();
            if (
              microphoneStatus.supported &&
              microphoneStatus.overall_access === "denied"
            ) {
              await revealMainWindowForPermissions();
              setOnboardingStep("permissions");
              return;
            }
          } catch (e) {
            console.warn("Failed to check Windows microphone permissions:", e);
            // If we can't check, proceed to main app and let them fix it there
          }
        }

        await finishReturningUser(retiredModelId);
      } else {
        // New user - start full onboarding
        setOnboardingStep("flow");
      }
    } catch (error) {
      console.error("Failed to check onboarding status:", error);
      setOnboardingStep("flow");
    }
  };

  // Debug: the real onboarding from Welcome, for testing it end to end.
  const runOnboarding = () => {
    clearOnboardingProgress();
    setOnboardingStep("flow");
  };

  // Debug: the real model migration screen. It leads with the selected model
  // if that's retired, otherwise with the first retired model on disk.
  const runModelMigration = async () => {
    const retired = await commands.getRetiredModels();
    if (retired.length === 0) {
      console.info("Model migration: no old-format models on disk");
      return;
    }
    const selected = settings?.selected_model;
    setMigrationModelId(
      retired.find((m) => m.id === selected)?.id ?? retired[0].id,
    );
    setOnboardingStep("migration");
  };

  // The update screen is over: the bar that waited for it comes out.
  const updateOver = () => {
    setOnboardingStep("done");
    if (barWaitsForUpdate.current) {
      barWaitsForUpdate.current = false;
      welcomeOver();
    }
  };

  const handleModelSelected = async () => {
    // Reached when the user picks a different model instead of updating.
    for (const model of await commands.getRetiredModels()) {
      await deleteRetiredModel(model.id);
    }
    updateOver();
  };

  // Still checking onboarding status
  if (onboardingStep === null) {
    return null;
  }

  // Select the content for the current step. NoticePanel is rendered once,
  // beside this node, so errors surface on every step, including onboarding.
  let content: ReactNode;
  if (onboardingPreview) {
    // Previews render in the same top-level slot as real onboarding, inert:
    // no prompts, downloads or setting writes.
    // Popsicle: on Settings' sheet when they're out of the bar, so the
    // screens aren't drawn over the whole window (and under the bar).
    const preview = (
      <div className="relative h-full">
        <OnboardingFlow
          preview
          previewStep={onboardingPreview}
          onComplete={() => setOnboardingPreview(null)}
        />
        <button
          type="button"
          onClick={() => setOnboardingPreview(null)}
          className={`${frame ? "absolute" : "fixed"} top-4 end-4 z-50 rounded-lg border border-line bg-background px-4 py-2 text-sm font-medium text-text shadow-lg hover:bg-logo-primary/20 cursor-pointer`}
        >
          {t("settings.debug.onboardingPreview.exitButton")}
        </button>
      </div>
    );
    content = frame ? (
      <SettingsFrame frame={frame}>{preview}</SettingsFrame>
    ) : (
      preview
    );
  } else if (onboardingStep === "flow") {
    content = (
      <OnboardingFlow
        onComplete={() => {
          setOnboardingStep("done");
          welcomeOver();
        }}
      />
    );
  } else if (onboardingStep === "permissions") {
    content = (
      <ReturningPermissions
        onComplete={() => {
          // A model to update keeps the window for its screen; the bar
          // comes out when that ends.
          if (migrationModelId) barWaitsForUpdate.current = true;
          else welcomeOver();
          void finishReturningUser(migrationModelId);
        }}
      />
    );
  } else if (onboardingStep === "migration" && migrationModelId) {
    content = (
      <ModelMigration
        inUseModelId={migrationModelId}
        onComplete={updateOver}
        onChooseAnother={() => setOnboardingStep("replaceModel")}
      />
    );
  } else if (onboardingStep === "replaceModel") {
    content = (
      <ReplaceModel
        onBack={() => setOnboardingStep("migration")}
        onComplete={handleModelSelected}
      />
    );
  } else {
    const page = (
      <div
        dir={direction}
        className={`${frame ? "h-full" : "h-screen"} flex flex-col select-none cursor-default`}
      >
        <ErrorBoundary context="What's New">
          <WhatsNewGate />
        </ErrorBoundary>
        {/* Popsicle: the sections as keys of the bar, along the top
          (in the frame's edge when there is one). */}
        {!frame && sectionKeys(false)}
        {/* Main content area that takes remaining space */}
        <div className="flex-1 flex overflow-hidden">
          {/* Scrollable content area */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Popsicle: the title and the tabs stay put; the page
              scrolls under them, its scrollbar starting below. */}
            <SectionHeader
              place={place}
              onTabChange={(tab) => setPlace({ section: place.section, tab })}
              search={
                searching
                  ? {
                      title: t("popsicle.search.results"),
                      description: t("popsicle.search.count", {
                        count: hits.length,
                        query: query.trim(),
                      }),
                    }
                  : undefined
              }
            />
            <div
              ref={settingsScrollRef}
              data-settings-page
              className="flex-1 overflow-y-auto"
            >
              {/* Models fills the window: its table scrolls, not the page. */}
              <div
                className={`flex flex-col items-center px-6 pt-1 pb-6 gap-5 ${place.section === "models" && !searching ? "h-full" : ""}`}
              >
                <SecureInputWarning />
                {/* Popsicle: a section that fails shows "Try again". */}
                {searching ? (
                  <SearchResults hits={hits} query={query} onPick={pick} />
                ) : (
                  <SectionBoundary
                    key={`${place.section}/${place.tab}`}
                    section={`${place.section}/${place.tab}`}
                  >
                    {renderSettingsContent(
                      place,
                      settings,
                      setOnboardingPreview,
                      runOnboarding,
                      runModelMigration,
                      go,
                    )}
                  </SectionBoundary>
                )}
              </div>
            </div>
          </div>
        </div>
        {/* Fixed footer at bottom */}
        <Footer onShowHistory={showHistory} />
        <FileDropOverlay onDropped={showHistory} />
      </div>
    );
    content = frame ? (
      <SettingsFrame frame={frame} keys={sectionKeys(true, true)}>
        {page}
      </SettingsFrame>
    ) : (
      page
    );
  }

  return (
    <>
      {content}
      <NoticePanel />
    </>
  );
}

export default App;
