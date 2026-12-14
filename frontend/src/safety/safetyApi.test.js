import { describe, expect, it } from "vitest";
import { diagnosticsText, fpsBucket } from "./safetyApi";
describe("diagnostics", () => {
    it("buckets fps", () => {
        expect([10, 25, 45, 60].map(fpsBucket)).toEqual(["<20", "20-40", "40-55", "55+"]);
    });
    it("lists version, graphics and the log, nothing else", () => {
        const t = diagnosticsText({ version: "0.1.0", python: "3.13", os: "Windows 11", machine: "AMD64", log: ["a", "b"] }, { quality: "low", fps: 41.6, gpu: "Intel(R) UHD", brain: "nvidia" });
        expect(t.split("\n")).toEqual(["NAMI 0.1.0 | Windows 11 AMD64 | Python 3.13", "graphics: low, 42 fps, Intel(R) UHD",
            "brain: nvidia", "--- last 2 log lines ---", "a", "b"]);
    });
});
