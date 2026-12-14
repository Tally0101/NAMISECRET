/** Notes the app sends straight into a voice call must not use the developer's name ("Tally").
 *  They say "the player" instead: the call's instructions (built by the backend, which personalizes
 *  them with backend/nami/personalize.py) already tell her the player's name, and the player's name
 *  is personal, so it isn't handed to the page (see test_config_reports_core_without_personal_details). */
export function personalize(text: string, name: string | null = null): string {
  if (!text || !text.includes("Tally")) return text;
  if (name) return text.replace(/\bTally\b/g, name);
  return text.replace(/\bTally\b/g, (_m, offset: number) => {
    const before = text.slice(0, offset).replace(/[\s"'*(]+$/, "");
    return !before || /[.!?:\n]$/.test(before) ? "The player" : "the player";
  });
}
