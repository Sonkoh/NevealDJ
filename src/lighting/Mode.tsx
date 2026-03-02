import { LightingProvider } from "./Context";
import LightingPanels from "./Panels";

function LightingMode() {
  return (
    <LightingProvider>
      <LightingPanels />
    </LightingProvider>
  );
}

export default LightingMode;
