
function LightningMode() {
  return (
    <main className="h-full flex flex-col min-h-0">
      <main className="grid grid-cols-[300px_1fr_300px] h-full">
        <div className="module-1">
          A
        </div>
        <div className="">

        </div>
        <div className="module-1">
          B
        </div>
      </main>
      <main className="grid grid-cols-[300px_1fr] h-[300px]">
        <div className="module-1">
          D
        </div>
        <div className="module-1">
          C
        </div>
      </main>
    </main>
  );
}

export default LightningMode;
