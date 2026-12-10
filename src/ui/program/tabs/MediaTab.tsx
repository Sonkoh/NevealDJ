import { A } from "../../../core/attributes.ts";
import { useProgrammer } from "../../../app/programmer.ts";
import { useT } from "../../../i18n/index.ts";
import { useAttrDisplay } from "../hooks.ts";
import { AttrRow } from "../widgets/AttrRow.tsx";

export function MediaTab() {
  const t = useT();
  const clip = useAttrDisplay(A.MediaClip);
  const prog = useProgrammer.getState();
  const cur = Math.round(clip.value ?? 0);
  return (
    <div className="nv-prog-media">
      {clip.supported && (
        <>
          <div className="nv-prog-section-title">{t("prog.media.clip")}</div>
          <div className="nv-prog-chips">
            <button className={"nv-prog-chip" + (cur === 0 ? " on" : "")} onClick={() => prog.setAttr(A.MediaClip, 0)}>{t("prog.media.none")}</button>
            {Array.from({ length: 16 }, (_, i) => i + 1).map((k) => (
              <button key={k} className={"nv-prog-chip" + (cur === k ? " on" : "")} onClick={() => prog.setAttr(A.MediaClip, k)}>{k}</button>
            ))}
          </div>
        </>
      )}
      <AttrRow attr={A.MediaClip} min={0} max={64} />
      <AttrRow attr={A.MediaSpeed}>
        <button className="nv-prog-btn xs" onClick={() => prog.setAttr(A.MediaSpeed, 1)}>1x</button>
      </AttrRow>
      <AttrRow attr={A.MediaFx} />
      <AttrRow attr={A.Dimmer} />
    </div>
  );
}
