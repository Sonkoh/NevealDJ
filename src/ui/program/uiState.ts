import { create } from "zustand";
import type { PresetFamily } from "../../show/types.ts";

export type ProgTab = "intensity" | "color" | "position" | "beam" | "gobo" | "fx" | "control" | "media";

interface ProgUi {
  tab: ProgTab;
  xyMode: "abs" | "rel";
  xyFine: boolean;
  poolFamily: PresetFamily;
  /** typed command line buffer (numeric FID entry) */
  cmd: string;
  cmdError: boolean;
  expandedEffect: string | null;
}

export const useProgUi = create<ProgUi>(() => ({
  tab: "intensity",
  xyMode: "abs",
  xyFine: false,
  poolFamily: "color",
  cmd: "",
  cmdError: false,
  expandedEffect: null,
}));
