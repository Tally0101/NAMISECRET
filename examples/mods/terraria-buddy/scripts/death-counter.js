// Example NAMI script mod (docs/MODDING.md). It runs in a sandbox: no network, no storage,
// no page access. It can only use the `nami` object below, and only what mod.json allows.
let deaths = 0;

function show() {
  nami.panel({
    title: "Death counter",
    text: deaths === 0 ? "No deaths yet. Nice!" : `Deaths this session: ${deaths}`,
    buttons: [{ id: "reset", label: "Reset" }],
  });
}

nami.on("game.event", (e) => {
  if (e.kind !== "death") return;
  deaths += 1;
  show();
  if (deaths % 5 === 0) nami.express({ emotion: "concerned", intensity: 0.6, gesture: "facepalm" });
});

nami.on("ui.click", (e) => {
  if (e.id === "reset") { deaths = 0; show(); nami.express({ emotion: "happy", intensity: 0.5, gesture: "nod" }); }
});

show();
