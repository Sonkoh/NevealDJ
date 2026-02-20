import { useState } from "react";
import BottomBar from "./ui/BottomBar";
import TopBar from "./ui/TopBar";
import LightingMode from "./lighting/LightingMode";
import { DJMode } from "./dj/Mode";

export function App() {
  const [mode, setMode] = useState("dj");
  return (
    <main className="flex flex-col h-screen">
      <TopBar mode={mode} setMode={setMode} />
      <main className="flex-1">
        {mode == "dj" ? <DJMode /> : null}
        {mode == "lighting" ? <LightingMode /> : null}
      </main>
      <BottomBar />
    </main>
  );
}
