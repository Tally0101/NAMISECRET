import { describe, expect, it } from "vitest";
import { personalize } from "./personalize";

describe("personalize", () => {
  it("uses the player's name", () => {
    expect(personalize("Tally just changed your outfit", "Rin")).toBe("Rin just changed your outfit");
  });
  it("says the player when there is no name", () => {
    expect(personalize("[app] new outfit: Tally just changed it. Thank Tally.", null))
      .toBe("[app] new outfit: The player just changed it. Thank the player.");
  });
  it("keeps other words", () => {
    expect(personalize("Tallyho", "Rin")).toBe("Tallyho");
  });
  it("defaults to the player", () => {
    expect(personalize("waiting for Tally to press start")).toBe("waiting for the player to press start");
  });
});
