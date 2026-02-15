import { useState } from "react";
import BottomBar from "./ui/BottomBar";
import TopBar from "./ui/TopBar";
import DJMode from "./dj/DJMode";
import LightingMode from "./lighting/LightingMode";

function App() {
  const [mode, setMode] = useState("dj");
  return (
    <main className="flex flex-col h-screen">
      <TopBar mode={mode} setMode={setMode} />
      {/* <main className="flex-1 module">
        {mode == "dj" ? <DJMode /> : null}
        {mode == "lighting" ? <LightingMode /> : null}
      </main>
      <BottomBar /> */}
    </main>
  );
}

export default App;
