/**
 * Quiz rounds (trivia night and "How well do you know me?"). Pure logic, tested.
 * In trivia Nami answers too: she knows a lot but not everything.
 */

export interface Question { q: string; choices: string[]; answer: number }

export interface QuizState {
  questions: Question[];
  index: number;
  tally: number;
  nami: number;
  picks: { tally: number | null; nami: number | null }[];
}

export const newQuiz = (questions: Question[]): QuizState =>
  ({ questions, index: 0, tally: 0, nami: 0, picks: questions.map(() => ({ tally: null, nami: null })) });

/** Nami's pick: right with probability `skill`, else a wrong choice. */
export function namiPick(q: Question, rand: () => number, skill = 0.7): number {
  if (rand() < skill) return q.answer;
  const wrong = q.choices.map((_, i) => i).filter((i) => i !== q.answer);
  return wrong[Math.floor(rand() * wrong.length)];
}

/** Lock in both answers for the current question and move on. */
export function answer(s: QuizState, tallyPick: number, namiChoice: number | null): { tallyRight: boolean; namiRight: boolean | null } {
  const q = s.questions[s.index];
  const tallyRight = tallyPick === q.answer;
  const namiRight = namiChoice === null ? null : namiChoice === q.answer;
  if (tallyRight) s.tally++;
  if (namiRight) s.nami++;
  s.picks[s.index] = { tally: tallyPick, nami: namiChoice };
  s.index++;
  return { tallyRight, namiRight };
}

export const done = (s: QuizState) => s.index >= s.questions.length;

export function result(s: QuizState): "win" | "loss" | "draw" {
  return s.tally > s.nami ? "win" : s.tally < s.nami ? "loss" : "draw";
}
