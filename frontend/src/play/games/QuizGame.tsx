/**
 * Trivia night (you vs Nami, questions from her AI in cached batches, or a built-in set) and
 * "How well do you know me?" (she quizzes you about what she remembers; then you quiz her back).
 */
import { useEffect, useRef, useState } from "react";
import { playApi, react, type PlayNami } from "../playApi";
import { playBus } from "../bus";
import { answer, done, namiPick, newQuiz, result, type QuizState } from "./quiz";

const TOPICS = ["general", "video games", "anime", "science", "music", "movies", "food", "animals", "space", "geography"];
const LETTERS = ["A", "B", "C", "D"];

export function QuizGame(props: { nami: PlayNami; mode: "trivia" | "knowme"; onClose: () => void }) {
  const { nami, mode } = props;
  const [topic, setTopic] = useState("video games");
  const [phase, setPhase] = useState<"menu" | "loading" | "asking" | "reveal" | "over">("menu");
  const [quiz, setQuiz] = useState<QuizState | null>(null);
  const [last, setLast] = useState<{ tally: number; nami: number | null } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [bubble, setBubble] = useState<string | null>(null);
  const [ask, setAsk] = useState("");
  const startedAt = useRef(0);
  const rand = useRef(Math.random);

  const say = (line: string) => { setBubble(line); };

  const start = async () => {
    setPhase("loading");
    setNote(null);
    try {
      const r = mode === "trivia" ? await playApi.trivia(topic) : await playApi.knowme();
      if (!r.questions.length) { setNote(("reason" in r && r.reason) || "No questions this time."); setPhase("menu"); return; }
      if (mode === "trivia" && "source" in r && r.source === "builtin") setNote("Offline set (Nami's AI is off or busy).");
      setQuiz(newQuiz(r.questions));
      startedAt.current = Date.now();
      setPhase("asking");
      say(await react(nami, mode, "start", mode === "trivia" ? `trivia night about ${topic} starts` : "you start quizzing Tally about what you remember",
        mode === "trivia" ? "Trivia time! Loser picks the next game." : "Okay, let's see how well you know me... I mean, how well I know YOU.",
        { emotion: "excited", intensity: 0.7, gesture: "cheer" }, { important: true }));
    } catch (e) { setNote((e as Error).message); setPhase("menu"); }
  };

  const pick = (i: number) => {
    if (!quiz || phase !== "asking") return;
    const q = quiz.questions[quiz.index];
    const her = mode === "trivia" ? namiPick(q, rand.current, 0.68) : null;
    const s = { ...quiz, picks: [...quiz.picks] };
    const r = answer(s, i, her);
    setQuiz(s);
    setLast({ tally: i, nami: her });
    setPhase("reveal");
    const face = r.tallyRight ? { emotion: "happy" as const, intensity: 0.6, gesture: "nod" as const }
      : { emotion: "playful" as const, intensity: 0.6, gesture: "smirk" as const };
    const line = mode === "knowme"
      ? (r.tallyRight ? "Yes! You remembered I remembered!" : `Nope, it's "${q.choices[q.answer]}". I remember these things!`)
      : r.tallyRight && r.namiRight === false ? "Ugh, you got me there."
      : !r.tallyRight && r.namiRight ? "Hehe, point for me!"
      : r.tallyRight ? "We both got it, nice." : "Neither of us? That one was evil.";
    nami.express(face);
    say(line);
    nami.sayLine(line);
  };

  const next = async () => {
    if (!quiz) return;
    if (!done(quiz)) { setPhase("asking"); setLast(null); return; }
    setPhase("over");
    const res = mode === "trivia" ? result(quiz) : "finished";
    const secs = (Date.now() - startedAt.current) / 1000;
    playBus.emit({ type: "game", game: mode, result: res, seconds: secs });
    const detail = mode === "trivia"
      ? `trivia about ${topic} is over: Tally ${quiz.tally}, you ${quiz.nami} out of ${quiz.questions.length}`
      : `quiz over: Tally got ${quiz.tally} of ${quiz.questions.length} right about themself`;
    const fallback = mode === "knowme" ? "That was fun. Your turn: ask me anything about me!"
      : res === "win" ? "Fine, you win this round. Rematch?" : res === "loss" ? "Big brain Nami strikes again!" : "A tie! Tiebreaker?";
    say(await react(nami, mode, "game over", detail, fallback,
      res === "loss" ? { emotion: "smug", intensity: 0.7, gesture: "cheer" } : { emotion: "happy", intensity: 0.7, gesture: "laugh" }, { important: true }));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const i = LETTERS.indexOf(e.key.toUpperCase());
      if (phase === "asking" && i >= 0) pick(i);
      else if (phase === "reveal" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); void next(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const q = quiz && quiz.index < quiz.questions.length ? quiz.questions[quiz.index] : null;
  const shown = phase === "reveal" && quiz ? quiz.questions[quiz.index - 1] : q;
  const title = mode === "trivia" ? "TRIVIA NIGHT" : "HOW WELL DO YOU KNOW ME?";

  return (
    <div className="game-panel play-game" role="dialog" aria-label={title}>
      <header>
        <span className="game-title">{title}</span>
        {quiz && <span className="game-score"><b>Tally {quiz.tally}</b>{mode === "trivia" && <> · <b className="nami">{quiz.nami} Nami</b></>} <small>({Math.min(quiz.index + (phase === "asking" ? 1 : 0), quiz.questions.length)}/{quiz.questions.length})</small></span>}
        <button className="icon-btn" onClick={props.onClose} aria-label="Close game">✕</button>
      </header>
      <div className="play-body">
        {bubble && <div className="game-bubble static">{bubble}</div>}
        {phase === "menu" && (
          <div className="play-menu">
            {mode === "trivia" ? (
              <label>Topic <select value={topic} onChange={(e) => setTopic(e.target.value)}>{TOPICS.map((t) => <option key={t}>{t}</option>)}</select></label>
            ) : (
              <p className="hint">Nami quizzes you about things she remembers about you (only approved memories, made on this PC's prompt and never saved). Then you quiz her back.</p>
            )}
            <button className="pill-btn" onClick={() => void start()}>start</button>
            {note && <p className="hint error">{note}</p>}
          </div>
        )}
        {phase === "loading" && <p className="hint">Nami is writing questions…</p>}
        {(phase === "asking" || phase === "reveal") && shown && (
          <div className="quiz">
            <p className="quiz-q">{shown.q}</p>
            <div className="quiz-choices">
              {shown.choices.map((c, i) => {
                const cls = phase !== "reveal" ? "" : i === shown.answer ? "right" : i === last?.tally ? "wrong" : "";
                return (
                  <button key={i} className={`quiz-choice ${cls}`} disabled={phase !== "asking"} onClick={() => pick(i)}>
                    <b>{LETTERS[i]}</b> {c}
                    {phase === "reveal" && last?.tally === i && <span className="tag">you</span>}
                    {phase === "reveal" && last?.nami === i && <span className="tag nami">Nami</span>}
                  </button>
                );
              })}
            </div>
            {phase === "reveal" && <button className="pill-btn" onClick={() => void next()}>{quiz && done(quiz) ? "results" : "next"} ⏎</button>}
            {note && <p className="hint">{note}</p>}
          </div>
        )}
        {phase === "over" && quiz && (
          <div className="play-menu">
            <p className="game-result">{mode === "trivia" ? (result(quiz) === "win" ? "You win!" : result(quiz) === "loss" ? "Nami wins!" : "Tie!") : `${quiz.tally} of ${quiz.questions.length}!`}</p>
            <button className="pill-btn" onClick={() => void start()}>{mode === "trivia" ? "rematch" : "again"}</button>
            {mode === "knowme" && (
              <form className="chat-input" onSubmit={(e) => { e.preventDefault(); if (!ask.trim()) return; void nami.sendText(`Quiz time, my turn to ask YOU: ${ask.trim()}`); setAsk(""); }}>
                <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Quiz her back: ask about her…" maxLength={300} />
                <button className="pill-btn small" type="submit">ask</button>
              </form>
            )}
          </div>
        )}
        <p className="hint">Answer with A–D or a click. Enter for the next question.</p>
      </div>
    </div>
  );
}
