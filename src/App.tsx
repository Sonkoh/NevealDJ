import { useState } from "react";
import BottomBar from "./ui/BottomBar";
import TopBar from "./ui/TopBar";
import LightingMode from "./lighting/Mode";
import { DJMode } from "./dj/Mode";
import ConfigWindow from "./config/ConfigWindow";

export function App() {
  const [mode, setMode] = useState("dj");
  const [configOpen, setConfigOpen] = useState(false);

  const handleOpenConfig = () => {
    setConfigOpen(true);
  };

  const handleCloseConfig = () => {
    setConfigOpen(false);
  };

  return (
    <main className="relative flex flex-col h-screen" onContextMenu={() => {return false}}>
      <TopBar mode={mode} setMode={setMode} onOpenConfig={handleOpenConfig} />
      <main className="flex-1">
        {mode == "dj" ? <DJMode /> : null}
        {mode == "lighting" ? <LightingMode /> : null}
      </main>
      <ConfigWindow open={configOpen} onClose={handleCloseConfig} />
      <BottomBar />
    </main>
  );
}
