import { useState } from "react";
import BottomBar from "./ui/BottomBar";
import TopBar from "./ui/TopBar";
import LightingMode from "./lighting/Mode";
import { LightingProvider } from "./lighting/Context";
import { DJMode } from "./dj/Mode";

export function App() {
  const [mode, setMode] = useState("dj");

  return (
    <LightingProvider>
      <main className="relative flex flex-col h-screen" onContextMenu={() => {return false}}>
        <TopBar mode={mode} setMode={setMode} />
        <main className="flex-1">
          {mode == "dj" ? <DJMode /> : null}
          {mode == "lighting" ? <LightingMode /> : null}
        </main>
        <BottomBar />
      </main>
    </LightingProvider>
  );
}
