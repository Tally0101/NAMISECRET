/**
 * Quiz rounds (trivia night and "How well do you know me?"). Pure logic, tested.
 * In trivia Nami answers too: she knows a lot but not everything.
 */
export const newQuiz = (questions) => ({ questions, index: 0, tally: 0, nami: 0, picks: questions.map(() => ({ tally: null, nami: null })) });
/** Nami's pick: right with probability `skill`, else a wrong choice. */
export function namiPick(q, rand, skill = 0.7) {
    if (rand() < skill)
        return q.answer;
    const wrong = q.choices.map((_, i) => i).filter((i) => i !== q.answer);
    return wrong[Math.floor(rand() * wrong.length)];
}
/** Lock in both answers for the current question and move on. */
export function answer(s, tallyPick, namiChoice) {
    const q = s.questions[s.index];
    const tallyRight = tallyPick === q.answer;
    const namiRight = namiChoice === null ? null : namiChoice === q.answer;
    if (tallyRight)
        s.tally++;
    if (namiRight)
        s.nami++;
    s.picks[s.index] = { tally: tallyPick, nami: namiChoice };
    s.index++;
    return { tallyRight, namiRight };
}
export const done = (s) => s.index >= s.questions.length;
export function result(s) {
    return s.tally > s.nami ? "win" : s.tally < s.nami ? "loss" : "draw";
}
