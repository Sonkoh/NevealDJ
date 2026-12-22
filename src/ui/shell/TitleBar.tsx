import { useEffect, useState } from "react";
import { useApp } from "../../app/store.ts";
import { renameShow } from "../../app/fileOps.ts";
import { platform } from "../../platform/index.ts";
import { useT } from "../../i18n/index.ts";
import { promptDialog } from "../common/Modal.tsx";
import { WindowButton } from "../common/WindowButton.tsx";

/** false while another window has the focus */
export function useWindowActive(): boolean {
  const [active, setActive] = useState(true);
  useEffect(() => {
    const on = () => setActive(true);
    const off = () => setActive(false);
    window.addEventListener("focus", on);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("focus", on);
      window.removeEventListener("blur", off);
    };
  }, []);
  return active;
}

/** minimize / maximize / close. The desktop window has no system frame; in the browser there is nothing to control. */
export function WindowButtons() {
  const t = useT();
  const win = platform.mainWindow;
  if (!win) return null;
  return (
    <div className="nv-winbtns">
      <WindowButton kind="min" label={t("win.minimize")} onClick={() => void win.minimize()} />
      <WindowButton kind="max" label={t("win.maximize")} onClick={() => void win.toggleMaximize()} />
      <WindowButton kind="close" label={t("win.close")} onClick={() => void win.close()} />
    </div>
  );
}

/** window title: show name with an "edited" subtitle */
export function ShowName() {
  const t = useT();
  const name = useApp((s) => s.show.name);
  const dirty = useApp((s) => s.dirty);
  return (
    <button
      type="button"
      className="nv-showname"
      data-tip={t("file.renameTip")}
      onClick={async () => {
        const n = await promptDialog({ title: t("file.rename"), defaultValue: name });
        if (n) renameShow(n);
      }}
    >
      <span className="nv-showname-text">{name}</span>
      {dirty && <span className="nv-showname-edited">{t("file.edited")}</span>}
    </button>
  );
}
