import { Component, type ReactNode } from "react";
import { t } from "../../i18n/index.ts";

/** keeps one broken panel from taking down the whole app */
export class ErrorBoundaryLite extends Component<{ name: string; children?: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`[ui] panel "${this.props.name}" crashed`, error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="nv-crash">
          <strong>{t("layout.panelCrashed")}</strong>
          <code>{this.state.error.message}</code>
          <button type="button" className="nv-btn nv-btn-default nv-btn-sm" onClick={() => this.setState({ error: null })}>
            {t("common.retry")}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
