import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { ConfigProvider } from "./config/ConfigContext";
import { I18nProvider } from "./i18n";
import { NotificationsProvider } from "./notifications/NotificationsContext";
import { App } from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ConfigProvider>
      <I18nProvider>
        <NotificationsProvider>
          <App />
          <div className="ambient-bg-layer opacity-40 pointer-events-none" />
        </NotificationsProvider>
      </I18nProvider>
    </ConfigProvider>
  </React.StrictMode>,
);
