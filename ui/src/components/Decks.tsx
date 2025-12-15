import { useEffect, useMemo, useState } from "react";
import Deck from "./Deck";
import Mixer from "./Mixer";

function Decks() {
  const [visible, setVisible] = useState(2);

  useEffect(() => {
    const load = async () => {
      try {
        const cfg = await (window as any).nevealdj?.getConfig?.();
        const count = Number(cfg?.mixer?.visibleDeckCount);
        if (Number.isFinite(count) && count > 0) {
          setVisible(Math.min(6, Math.floor(count)));
        }
      } catch (err) {
        console.warn("Decks: config load failed", err);
      }
    };
    load();
  }, []);

  const oddDecks = useMemo(
    () => Array.from({ length: visible }, (_, i) => i + 1).filter((n) => n % 2 === 1),
    [visible],
  );
  const evenDecks = useMemo(
    () => Array.from({ length: visible }, (_, i) => i + 1).filter((n) => n % 2 === 0),
    [visible],
  );

  return (
    <main className="grid grid-cols-[1fr_auto_1fr]">
      <main>
        {oddDecks.map((id) => (
          <Deck key={id} id={id} />
        ))}
      </main>
      <Mixer />
      <main>
        {evenDecks.map((id) => (
          <Deck key={id} id={id} />
        ))}
      </main>
    </main>
  );
}

export default Decks;
