/**
 * Tells the user at start when a newer Neveal has been published. It only asks the web which version is the last one
 * and sends nothing about this computer. No internet, or a web that does not answer: no notice, and nothing waits for it.
 */
import { version as VERSION } from "../../package.json";
import { platform } from "../platform/index.ts";
import { alertDialog } from "../ui/common/Modal.tsx";
import { t } from "../i18n/index.ts";
import { newer } from "./version.ts";

const URL = "https://neveal.sonkoh.com/api/launcher/version";

export async function checkForUpdate(): Promise<void> {
  if (!platform.isDesktop) return;
  try {
    const r = await fetch(URL, { signal: AbortSignal.timeout(8000), credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
    if (!r.ok) return;
    const last: unknown = JSON.parse(((await r.json()) as { body: string }).body).version;
    if (newer(last, VERSION)) await alertDialog({ title: t("update.title"), message: t("update.body", { now: VERSION, last }) });
  } catch {
    /* offline */
  }
}
