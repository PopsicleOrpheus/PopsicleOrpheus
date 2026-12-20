import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { Send } from "lucide-react";
import { commands, type ChatLine } from "@/bindings";

/**
 * A little chat with Popsicle, on the local model (popsicle/companion.rs).
 * It starts from what Popsicle leaned out of the bar with, or a hello.
 * Clicking to write brings Popsicle forward so the Freezer gets the keys;
 * a dictation lands here too. The Freezer's ✕ closes it.
 */
export function Chat({ sound }: { sound: (kind: "default") => void }) {
  const { t } = useTranslation();
  const [lines, setLines] = useState<ChatLine[]>(() => [
    { me: false, text: t("popsicle.cozy.chat.hello") },
  ]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [noModel, setNoModel] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [lines, busy]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    sound("default");
    const history = [...lines, { me: true, text }];
    setLines(history);
    setDraft("");
    setBusy(true);
    try {
      const reply = await commands.popsicleCompanionChat(history);
      if (reply.status === "ok") {
        setLines((l) => [...l, { me: false, text: reply.data }]);
      } else if (reply.error === "no-model") {
        setNoModel(true);
      } else {
        setLines((l) => [
          ...l,
          { me: false, text: t("popsicle.cozy.chat.failed") },
        ]);
      }
    } finally {
      setBusy(false);
    }
  };

  const takeKeyboard = () => {
    invoke("popsicle_freezer_take_keyboard").catch(() => {});
  };

  return (
    <section
      className="cz-card cz-chat"
      aria-label={t("popsicle.cozy.chat.title")}
    >
      <header>
        <h2>{t("popsicle.cozy.chat.title")}</h2>
      </header>
      <div className="cz-lines" ref={listRef} aria-live="polite">
        {lines.map((line, i) => (
          <p key={i} className={line.me ? "cz-me" : "cz-pop"}>
            {line.text}
          </p>
        ))}
        {busy && (
          <p className="cz-pop cz-thinking">
            {t("popsicle.cozy.chat.thinking")}
          </p>
        )}
        {noModel && (
          <div className="cz-pop cz-nomodel">
            <p>{t("popsicle.cozy.chat.noModel")}</p>
            <button
              type="button"
              onClick={() => {
                sound("default");
                invoke("popsicle_open_section", {
                  section: "text/model",
                }).catch(() => {});
              }}
            >
              {t("popsicle.cozy.chat.openModel")}
            </button>
          </div>
        )}
      </div>
      <form className="cz-say" onSubmit={send}>
        <input
          type="text"
          value={draft}
          maxLength={500}
          placeholder={t("popsicle.cozy.chat.placeholder")}
          onChange={(e) => setDraft(e.target.value)}
          onPointerDown={takeKeyboard}
          onFocus={takeKeyboard}
        />
        <button
          type="submit"
          disabled={!draft.trim() || busy}
          aria-label={t("popsicle.cozy.chat.send")}
          title={t("popsicle.cozy.chat.send")}
        >
          <Send strokeWidth={2.4} />
        </button>
      </form>
    </section>
  );
}
