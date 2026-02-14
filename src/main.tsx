import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { ConfigProvider } from "./config/ConfigContext";
import { I18nProvider } from "./i18n";
import { NotificationsProvider } from "./notifications/NotificationsContext";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ConfigProvider>
      <I18nProvider>
        <NotificationsProvider>
          <App />
        </NotificationsProvider>
      </I18nProvider>
    </ConfigProvider>
  </React.StrictMode>,
);
