import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Trivia night (you vs Nami, questions from her AI in cached batches, or a built-in set) and
 * "How well do you know me?" (she quizzes you about what she remembers; then you quiz her back).
 */
import { useEffect, useRef, useState } from "react";
import { playApi, react } from "../playApi";
import { playBus } from "../bus";
import { answer, done, namiPick, newQuiz, result } from "./quiz";
const TOPICS = ["general", "video games", "anime", "science", "music", "movies", "food", "animals", "space", "geography"];
const LETTERS = ["A", "B", "C", "D"];
export function QuizGame(props) {
    const { nami, mode } = props;
    const [topic, setTopic] = useState("video games");
    const [phase, setPhase] = useState("menu");
    const [quiz, setQuiz] = useState(null);
    const [last, setLast] = useState(null);
    const [note, setNote] = useState(null);
    const [bubble, setBubble] = useState(null);
    const [ask, setAsk] = useState("");
    const startedAt = useRef(0);
    const rand = useRef(Math.random);
    const say = (line) => { setBubble(line); };
    const start = async () => {
        setPhase("loading");
        setNote(null);
        try {
            const r = mode === "trivia" ? await playApi.trivia(topic) : await playApi.knowme();
            if (!r.questions.length) {
                setNote(("reason" in r && r.reason) || "No questions this time.");
                setPhase("menu");
                return;
            }
            if (mode === "trivia" && "source" in r && r.source === "builtin")
                setNote("Offline set (Nami's AI is off or busy).");
            setQuiz(newQuiz(r.questions));
            startedAt.current = Date.now();
            setPhase("asking");
            say(await react(nami, mode, "start", mode === "trivia" ? `trivia night about ${topic} starts` : "you start quizzing Tally about what you remember", mode === "trivia" ? "Trivia time! Loser picks the next game." : "Okay, let's see how well you know me... I mean, how well I know YOU.", { emotion: "excited", intensity: 0.7, gesture: "cheer" }, { important: true }));
        }
        catch (e) {
            setNote(e.message);
            setPhase("menu");
        }
    };
    const pick = (i) => {
        if (!quiz || phase !== "asking")
            return;
        const q = quiz.questions[quiz.index];
        const her = mode === "trivia" ? namiPick(q, rand.current, 0.68) : null;
        const s = { ...quiz, picks: [...quiz.picks] };
        const r = answer(s, i, her);
        setQuiz(s);
        setLast({ tally: i, nami: her });
        setPhase("reveal");
        const face = r.tallyRight ? { emotion: "happy", intensity: 0.6, gesture: "nod" }
            : { emotion: "playful", intensity: 0.6, gesture: "smirk" };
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
        if (!quiz)
            return;
        if (!done(quiz)) {
            setPhase("asking");
            setLast(null);
            return;
        }
        setPhase("over");
        const res = mode === "trivia" ? result(quiz) : "finished";
        const secs = (Date.now() - startedAt.current) / 1000;
        playBus.emit({ type: "game", game: mode, result: res, seconds: secs });
        const detail = mode === "trivia"
            ? `trivia about ${topic} is over: Tally ${quiz.tally}, you ${quiz.nami} out of ${quiz.questions.length}`
            : `quiz over: Tally got ${quiz.tally} of ${quiz.questions.length} right about themself`;
        const fallback = mode === "knowme" ? "That was fun. Your turn: ask me anything about me!"
            : res === "win" ? "Fine, you win this round. Rematch?" : res === "loss" ? "Big brain Nami strikes again!" : "A tie! Tiebreaker?";
        say(await react(nami, mode, "game over", detail, fallback, res === "loss" ? { emotion: "smug", intensity: 0.7, gesture: "cheer" } : { emotion: "happy", intensity: 0.7, gesture: "laugh" }, { important: true }));
    };
    useEffect(() => {
        const onKey = (e) => {
            const tag = e.target?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT")
                return;
            const i = LETTERS.indexOf(e.key.toUpperCase());
            if (phase === "asking" && i >= 0)
                pick(i);
            else if (phase === "reveal" && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                void next();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });
    const q = quiz && quiz.index < quiz.questions.length ? quiz.questions[quiz.index] : null;
    const shown = phase === "reveal" && quiz ? quiz.questions[quiz.index - 1] : q;
    const title = mode === "trivia" ? "TRIVIA NIGHT" : "HOW WELL DO YOU KNOW ME?";
    return (_jsxs("div", { className: "game-panel play-game", role: "dialog", "aria-label": title, children: [_jsxs("header", { children: [_jsx("span", { className: "game-title", children: title }), quiz && _jsxs("span", { className: "game-score", children: [_jsxs("b", { children: ["Tally ", quiz.tally] }), mode === "trivia" && _jsxs(_Fragment, { children: [" \u00B7 ", _jsxs("b", { className: "nami", children: [quiz.nami, " Nami"] })] }), " ", _jsxs("small", { children: ["(", Math.min(quiz.index + (phase === "asking" ? 1 : 0), quiz.questions.length), "/", quiz.questions.length, ")"] })] }), _jsx("button", { className: "icon-btn", onClick: props.onClose, "aria-label": "Close game", children: "\u2715" })] }), _jsxs("div", { className: "play-body", children: [bubble && _jsx("div", { className: "game-bubble static", children: bubble }), phase === "menu" && (_jsxs("div", { className: "play-menu", children: [mode === "trivia" ? (_jsxs("label", { children: ["Topic ", _jsx("select", { value: topic, onChange: (e) => setTopic(e.target.value), children: TOPICS.map((t) => _jsx("option", { children: t }, t)) })] })) : (_jsx("p", { className: "hint", children: "Nami quizzes you about things she remembers about you (only approved memories, made on this PC's prompt and never saved). Then you quiz her back." })), _jsx("button", { className: "pill-btn", onClick: () => void start(), children: "start" }), note && _jsx("p", { className: "hint error", children: note })] })), phase === "loading" && _jsx("p", { className: "hint", children: "Nami is writing questions\u2026" }), (phase === "asking" || phase === "reveal") && shown && (_jsxs("div", { className: "quiz", children: [_jsx("p", { className: "quiz-q", children: shown.q }), _jsx("div", { className: "quiz-choices", children: shown.choices.map((c, i) => {
                                    const cls = phase !== "reveal" ? "" : i === shown.answer ? "right" : i === last?.tally ? "wrong" : "";
                                    return (_jsxs("button", { className: `quiz-choice ${cls}`, disabled: phase !== "asking", onClick: () => pick(i), children: [_jsx("b", { children: LETTERS[i] }), " ", c, phase === "reveal" && last?.tally === i && _jsx("span", { className: "tag", children: "you" }), phase === "reveal" && last?.nami === i && _jsx("span", { className: "tag nami", children: "Nami" })] }, i));
                                }) }), phase === "reveal" && _jsxs("button", { className: "pill-btn", onClick: () => void next(), children: [quiz && done(quiz) ? "results" : "next", " \u23CE"] }), note && _jsx("p", { className: "hint", children: note })] })), phase === "over" && quiz && (_jsxs("div", { className: "play-menu", children: [_jsx("p", { className: "game-result", children: mode === "trivia" ? (result(quiz) === "win" ? "You win!" : result(quiz) === "loss" ? "Nami wins!" : "Tie!") : `${quiz.tally} of ${quiz.questions.length}!` }), _jsx("button", { className: "pill-btn", onClick: () => void start(), children: mode === "trivia" ? "rematch" : "again" }), mode === "knowme" && (_jsxs("form", { className: "chat-input", onSubmit: (e) => { e.preventDefault(); if (!ask.trim())
                                    return; void nami.sendText(`Quiz time, my turn to ask YOU: ${ask.trim()}`); setAsk(""); }, children: [_jsx("input", { value: ask, onChange: (e) => setAsk(e.target.value), placeholder: "Quiz her back: ask about her\u2026", maxLength: 300 }), _jsx("button", { className: "pill-btn small", type: "submit", children: "ask" })] }))] })), _jsx("p", { className: "hint", children: "Answer with A\u2013D or a click. Enter for the next question." })] })] }));
}
