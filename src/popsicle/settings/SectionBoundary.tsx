import { Component, type ErrorInfo, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";

/*
 * Around each settings section: if it fails to draw, a short note and
 * "Try again" instead of a blank page, and the error goes to the app's log
 * (the page's console isn't in it), so it can be looked into.
 */

interface Props {
  section: string;
  children: ReactNode;
}

interface State {
  failed: boolean;
}

export class SectionBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const message = `settings section "${this.props.section}" failed: ${
      error?.stack ?? String(error)
    }\n${info.componentStack ?? ""}`;
    console.error(message);
    invoke("popsicle_log_error", { message }).catch(() => {});
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return <Failed onRetry={() => this.setState({ failed: false })} />;
  }
}

function Failed({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="mx-auto flex max-w-3xl w-full flex-col items-center gap-3 rounded-2xl border border-line bg-surface px-6 py-10 text-center">
      <p className="text-sm font-semibold">
        {t("popsicle.sectionFailed.title")}
      </p>
      <p className="text-xs text-ink-2">{t("popsicle.sectionFailed.hint")}</p>
      <Button variant="secondary" size="md" onClick={onRetry}>
        <span className="inline-flex items-center gap-1.5">
          <RotateCcw className="size-3.5" />
          {t("popsicle.sectionFailed.retry")}
        </span>
      </Button>
    </div>
  );
}
