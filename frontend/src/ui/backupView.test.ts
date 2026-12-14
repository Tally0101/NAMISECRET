import { describe as suite, expect, it } from "vitest";
import { describe, reasonLabel, sizeLabel, whenLabel } from "./backupView";

suite("backupView", () => {
  it("labels reasons in plain words", () => {
    expect(reasonLabel("manual")).toBe("made by you");
    expect(reasonLabel("before-update")).toBe("before an update");
    expect(reasonLabel("odd")).toBe("odd");
  });
  it("formats sizes", () => {
    expect(sizeLabel(500)).toBe("500 B");
    expect(sizeLabel(2048)).toBe("2 KB");
    expect(sizeLabel(3 * 1024 * 1024)).toBe("3.0 MB");
  });
  it("says today for a backup made earlier today", () => {
    const now = new Date(2027, 0, 10, 18, 0).getTime() / 1000;
    expect(whenLabel(now - 3600, now)).toMatch(/^today /);
    expect(whenLabel(now - 86400, now)).toMatch(/^yesterday /);
    expect(whenLabel(now - 5 * 86400, now)).not.toMatch(/today|yesterday/);
  });
  it("joins it all", () => {
    const now = new Date(2027, 0, 10, 18, 0).getTime() / 1000;
    expect(describe({ name: "x", created_at: now - 60, reason: "daily", size: 4096, files: 3, app_version: "0.1.0" }, now))
      .toMatch(/^today .* · daily · 4 KB$/);
  });
});
