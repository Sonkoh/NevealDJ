import { useEffect, useRef, useState } from "react";
import { getStoreValue, setStoreValue } from "../../../shared/utils/tauriStore";

type UseCuePageStateArgs = {
  cuePageStateKey: string;
  cueColumns: number;
  cueMinRowHeight: number;
  cueTotal: number;
  variant: "full" | "bottom" | "cues" | "workspace";
  sourceId: string;
};

export const useCuePageState = ({
  cuePageStateKey,
  cueColumns,
  cueMinRowHeight,
  cueTotal,
  variant,
  sourceId,
}: UseCuePageStateArgs) => {
  const cueGridRef = useRef<HTMLDivElement | null>(null);
  const [cuePage, setCuePage] = useState(0);
  const [cuePageSize, setCuePageSize] = useState(20);
  const cuePageRef = useRef<number>(0);
  const cuePageSizeRef = useRef<number>(20);
  const cuePageStateRef = useRef<string | null>(null);
  const cuePageStateIgnoreRef = useRef<boolean>(false);
  const cueMaxPage = Math.max(0, Math.ceil(cueTotal / cuePageSize) - 1);

  useEffect(() => {
    cuePageRef.current = cuePage;
  }, [cuePage]);

  useEffect(() => {
    cuePageSizeRef.current = cuePageSize;
  }, [cuePageSize]);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const stored = await getStoreValue(cuePageStateKey);
      if (!mounted || !stored || typeof stored !== "object") return;
      const payload = stored as any;
      const nextPage = Number.isFinite(payload?.page) ? Math.max(0, Math.floor(payload.page)) : null;
      const nextPageSize = Number.isFinite(payload?.pageSize)
        ? Math.max(1, Math.floor(payload.pageSize))
        : null;
      const shouldUpdatePage = nextPage !== null && nextPage !== cuePageRef.current;
      const shouldUpdateSize = nextPageSize !== null && nextPageSize !== cuePageSizeRef.current;
      cuePageStateRef.current = JSON.stringify(payload);
      if (shouldUpdatePage || shouldUpdateSize) {
        cuePageStateIgnoreRef.current = true;
      }
      if (shouldUpdatePage && nextPage !== null) {
        setCuePage(nextPage);
      }
      if (shouldUpdateSize && nextPageSize !== null) {
        setCuePageSize(nextPageSize);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [cuePageStateKey]);

  useEffect(() => {
    if (cuePageStateIgnoreRef.current) {
      cuePageStateIgnoreRef.current = false;
      return;
    }
    const payload = {
      page: cuePage,
      pageSize: cuePageSize,
      sourceId,
    };
    const nextValue = JSON.stringify(payload);
    if (cuePageStateRef.current === nextValue) return;
    cuePageStateRef.current = nextValue;
    void setStoreValue(cuePageStateKey, payload);
  }, [cuePage, cuePageSize, cuePageStateKey]);

  useEffect(() => {
    setCuePage((prev) => Math.max(0, Math.min(cueMaxPage, prev)));
  }, [cueMaxPage]);

  useEffect(() => {
    const element = cueGridRef.current;
    if (variant !== "full") return;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect?.height) return;
      const rows = Math.max(1, Math.floor(rect.height / cueMinRowHeight));
      const nextSize = Math.max(1, rows * cueColumns - 1);
      setCuePageSize((prev) => (prev === nextSize ? prev : nextSize));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [cueColumns, cueMinRowHeight, variant]);

  return {
    cueGridRef,
    cueMaxPage,
    cuePage,
    setCuePage,
    cuePageSize,
    setCuePageSize,
    cuePageRef,
    cuePageSizeRef,
    cuePageStateRef,
    cuePageStateIgnoreRef,
  };
};
