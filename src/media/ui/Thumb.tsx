import { useEffect, useRef } from "react";
import type { MediaItem } from "../../show/types.ts";
import { registerThumb } from "../thumbs.ts";

/** live media thumbnail (rendered by the shared media compositor) */
export function MediaThumb({ item, w = 128, h = 72, className }: { item: MediaItem; w?: number; h?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const handle = useRef<ReturnType<typeof registerThumb> | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    handle.current = registerThumb(c, item);
    return () => {
      handle.current?.dispose();
      handle.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, h]);
  useEffect(() => {
    handle.current?.update(item);
  }, [item]);
  return <canvas ref={ref} width={w} height={h} className={"nv-media-thumb" + (className ? " " + className : "")} />;
}
