import React from 'react';
import { I18nContext } from "../../i18n";

type Props = {
  children: React.ReactNode;
};

type State = {
  error: Error | null;
  info?: React.ErrorInfo;
};

export default class ErrorBoundary extends React.Component<Props, State> {
  static contextType = I18nContext;
  declare context: React.ContextType<typeof I18nContext>;

  constructor(props: Props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Store info in state so we can render it
    this.setState({ info });
    try {
      console.error('[ErrorBoundary] Caught error:', error, info?.componentStack);
      // If native bridge exposes a logging API, use it.
      const bridge = (window as any).nevealdj;
      if (bridge?.logError) {
        bridge.logError({ message: String(error?.message ?? 'unknown'), stack: String(info?.componentStack ?? ''), extra: { source: 'ErrorBoundary' } });
      }
    } catch (e) {
      // ignore
    }
  }

  render() {
    const { t } = this.context || { t: (_key: string, fallback?: string) => fallback || _key };

    if (this.state.error) {
      return (
        <div className="p-4 text-sm text-red-700 bg-red-50 h-full overflow-auto">
          <strong>{t("errorBoundary.title")}</strong>
          <div className="mt-2">
            <div><strong>{t("errorBoundary.messageLabel")}</strong> {this.state.error?.message}</div>
            {this.state.info?.componentStack ? (
              <pre className="mt-2 text-xs whitespace-pre-wrap">{this.state.info.componentStack}</pre>
            ) : null}
            <div className="mt-3 text-xs text-gray-600">{t("errorBoundary.consoleHint")}</div>
          </div>
        </div>
      );
    }

    return this.props.children as React.ReactElement;
  }
}
