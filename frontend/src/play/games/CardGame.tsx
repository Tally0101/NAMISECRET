/** Neon Eights against Nami: match the colour or the number; 8s are wild. Just for fun. */
import { useRef, useState } from "react";
import { playBus } from "../bus";
import { react, type PlayNami } from "../playApi";
import { canPlay, draw, label, namiTurn, newEights, pass, play, playable, SUITS, top, type Card, type EightsState, type Suit } from "./cards";

const HEX: Record<Suit, string> = { pink: "#ff4fd8", cyan: "#7df9ff", lime: "#b8ff5c", gold: "#ffd36e" };

function CardFace(p: { c: Card; onClick?: () => void; dim?: boolean; big?: boolean }) {
  return (
    <button className={`card ${p.big ? "big" : ""} ${p.dim ? "dim" : ""}`} style={{ borderColor: HEX[p.c.suit], color: HEX[p.c.suit] }}
      onClick={p.onClick} disabled={!p.onClick} aria-label={`${p.c.suit} ${label(p.c)}`}>
      {label(p.c)}<small>{p.c.rank === 8 ? "wild" : p.c.suit}</small>
    </button>
  );
}

export function CardGame(props: { nami: PlayNami; onClose: () => void }) {
  const { nami } = props;
  const [s, setS] = useState<EightsState | null>(null);
  const [, rerender] = useState(0);
  const [picking, setPicking] = useState<Card | null>(null);
  const [bubble, setBubble] = useState<string | null>(null);
  const startedAt = useRef(0);
  const refresh = () => rerender((x) => x + 1);

  const start = () => {
    setS(newEights((Date.now() & 0xfffff) | 1));
    startedAt.current = Date.now();
    setBubble("Neon Eights! Match the colour or the number. Eights are wild.");
    nami.express({ emotion: "playful", intensity: 0.6, gesture: "smirk" });
  };

  const end = async (st: EightsState) => {
    const res = st.winner === 0 ? "win" : "loss";
    playBus.emit({ type: "game", game: "cards", result: res, seconds: (Date.now() - startedAt.current) / 1000 });
    setBubble(await react(nami, "cards", "game over", `${res === "win" ? "Tally" : "you"} won Neon Eights; the other still had ${st.hands[res === "win" ? 1 : 0].length} cards`,
      res === "win" ? "Noooo, I had a plan!" : "Read 'em and weep!",
      res === "win" ? { emotion: "frustrated", intensity: 0.5, gesture: "facepalm" } : { emotion: "smug", intensity: 0.7, gesture: "cheer" }, { important: true }));
  };

  const herTurn = (st: EightsState) => {
    window.setTimeout(() => {
      if (st.winner !== null || st.turn !== 1) return;
      const m = namiTurn(st);
      if (m.played?.rank === 8) { setBubble(`Eight! Colour is now ${m.suit}.`); nami.express({ emotion: "smug", intensity: 0.6, gesture: "smirk" }); }
      else if (!m.played) { setBubble(m.drew ? "Ugh, nothing. I'll pass." : "Pass."); nami.express({ emotion: "annoyed", intensity: 0.4, gesture: "eye_roll" }); }
      else if (st.hands[1].length === 1) { setBubble("Last card~"); nami.express({ emotion: "excited", intensity: 0.7, gesture: "cheer" }); }
      refresh();
      if (st.winner !== null) void end(st);
    }, 900);
  };

  const mine = (c: Card) => {
    if (!s || s.turn !== 0 || s.winner !== null || !canPlay(s, c)) return;
    if (c.rank === 8) { setPicking(c); return; }
    play(s, 0, c);
    afterMine();
  };
  const afterMine = () => {
    if (!s) return;
    refresh();
    if (s.winner !== null) { void end(s); return; }
    if (s.hands[0].length === 1) setBubble("Wait, you're on your last card?!");
    herTurn(s);
  };
  const choose = (suit: Suit) => {
    if (!s || !picking) return;
    play(s, 0, picking, suit);
    setPicking(null);
    afterMine();
  };
  const drawOne = () => {
    if (!s) return;
    draw(s, 0);
    refresh();
  };
  const passTurn = () => {
    if (!s || !pass(s, 0)) return;
    refresh();
    herTurn(s);
  };

  const canAct = s && s.turn === 0 && s.winner === null;
  return (
    <div className="game-panel play-game" role="dialog" aria-label="Neon Eights">
      <header>
        <span className="game-title">NEON EIGHTS</span>
        {s && <span className="game-score">Nami has <b className="nami">{s.hands[1].length}</b> cards · deck {s.deck.length}</span>}
        <button className="icon-btn" onClick={props.onClose} aria-label="Close game">✕</button>
      </header>
      <div className="play-body">
        {bubble && <div className="game-bubble static">{bubble}</div>}
        {!s ? (
          <div className="play-menu"><button className="pill-btn" onClick={start}>deal</button>
            <p className="hint">Get rid of all your cards first. Match the colour or the number; an 8 is wild and lets you pick the colour.</p></div>
        ) : (
          <>
            <div className="card-row nami-hand">{s.hands[1].map((_, i) => <span key={i} className="card back" />)}</div>
            <div className="card-table">
              <CardFace c={top(s)} big />
              <span className="suit-dot" style={{ background: HEX[s.suit] }} title={`colour to match: ${s.suit}`} />
              <span className="hint">{s.winner === 0 ? "You win!" : s.winner === 1 ? "Nami wins!" : s.turn === 0 ? "Your turn" : "Nami is thinking…"}</span>
            </div>
            {picking ? (
              <div className="card-row">{SUITS.map((x) => <button key={x} className="pill-btn small" style={{ borderColor: HEX[x], color: HEX[x] }} onClick={() => choose(x)}>{x}</button>)}</div>
            ) : (
              <div className="card-row">
                {s.hands[0].map((c, i) => <CardFace key={`${c.suit}${c.rank}${i}`} c={c} dim={!canAct || !canPlay(s, c)} onClick={canAct && canPlay(s, c) ? () => mine(c) : undefined} />)}
              </div>
            )}
            <div className="card-row">
              {canAct && !playable(s, 0).length && !s.drewThisTurn && <button className="pill-btn small" onClick={drawOne}>draw a card</button>}
              {canAct && s.drewThisTurn && <button className="pill-btn small ghost" onClick={passTurn}>pass</button>}
              {s.winner !== null && <button className="pill-btn" onClick={start}>deal again</button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
