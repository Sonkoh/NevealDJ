export function DeckHotCues() {
    return (
        <main className="flex flex-row">
            {["A", "B", "C", "D", "E", "F", "G", "H"].map((hotCue) => (
                <div key={hotCue} className="module-1 flex-1 cursor-pointer px-1.5 pt-1.5 active:bg-[#0e1116]!">
                    <div className="h-px w-full bg-white/40"></div>
                    <div className="py-0.5 text-[.7em]">{hotCue}</div>
                </div>
            ))}
        </main>
    );
}
