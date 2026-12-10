import { createRoot } from "react-dom/client";
import { lazy, Suspense } from "react";
import "./styles/tokens.css";
import "./styles/app.css";
import "./i18n/shell.ts";

const root = createRoot(document.getElementById("root")!);

if (location.hash.startsWith("#/output/")) {
  // fullscreen media output window (media module)
  document.body.classList.add("nv-output-body");
  const OutputWindow = lazy(() => import("./media/ui/OutputWindow.tsx"));
  root.render(
    <Suspense fallback={null}>
      <OutputWindow />
    </Suspense>,
  );
} else {
  import("./App.tsx").then(({ default: App }) => root.render(<App />));
}
