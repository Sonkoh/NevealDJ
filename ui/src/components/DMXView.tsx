import DMXChannel from "./DMXChannel";
import Fader from "./Fader";

function DMXView({ range }: { range: ArrayIterator<number> }) {
  return (
    <main className="flex flex-row h-full max-w-[100vw] overflow-x-scroll">
      {range.map((channel) => (
        <div className="module-1 h-full p-2 flex justify-center flex-col items-center">
          <DMXChannel value={(channel)} />
          <Fader value={0} height={200} ticks={10} min={0} max={255} onChange={() => { }} />
          <DMXChannel value={0} />
        </div>
      ))}
      <div className="module-1 w-full"></div>
    </main>
  );
}

export default DMXView;
