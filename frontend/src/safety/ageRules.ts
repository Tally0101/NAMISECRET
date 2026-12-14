/**
 * 18+ gate helpers. Neutral: month and year pickers start empty, the years run from this year
 * back 100 years with no marked "right" answer, and the screen doesn't say which age passes
 * before the player answers. The backend decides and stores only age_ok / refused.
 */
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];

export function yearOptions(today: Date): number[] {
  const y = today.getFullYear();
  return Array.from({ length: 101 }, (_, i) => y - i);
}

export function canSubmit(month: string, year: string): boolean {
  return /^(?:[1-9]|1[0-2])$/.test(month) && /^\d{4}$/.test(year);
}
