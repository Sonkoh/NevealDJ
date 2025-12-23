import Fader from "./Fader";

function DMXView({ range }: { range: number[] }) {
  return (
    <main className="flex flex-row h-full">
      {range.map((channel) => (
        <div className="module-1 h-full">
          <Fader value={0} onChange={() => {}} />
        </div>
      ))}
    </main>
  );
}

export default DMXView;
