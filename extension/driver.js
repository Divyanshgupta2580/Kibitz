// Extension driver: watches the board and asks the local Kibitz server for hints.
// Concatenated after overlay.js into content.js by scripts/build-extension.mjs.
(() => {
  const API = "http://localhost:4173/api/hint";

  let lastKey = "";
  let timer = null;
  let seq = 0;
  let warnedOffline = false;

  // Debug breadcrumb readable from the page DOM, so the running content
  // script can be inspected without the extension devtools.
  function status(value) {
    document.querySelector("svg.kibitz-overlay")?.setAttribute("data-kibitz-status", value);
  }

  function turnOf(position) {
    if (position.fen) return position.fen.split(" ")[1];
    return position.moves.length % 2 === 0 ? "w" : "b";
  }

  async function tick() {
    const overlay = globalThis.__kibitzOverlay;
    if (!overlay) return status("no-overlay");

    const config = overlay.config;
    const position = overlay.position();
    if (!position) {
      overlay.clear();
      lastKey = "";
      return status("no-position");
    }

    const turn = turnOf(position);
    const key = JSON.stringify([position, turn, config.multiPv, config.depth, config.showOpponent, config.myColor]);
    if (key === lastKey) return;
    lastKey = key;

    if (!overlay.myTurn(turn)) {
      overlay.clear();
      return status("opponent-turn");
    }

    const params = new URLSearchParams();
    if (position.fen) params.set("fen", position.fen);
    else params.set("moves", position.moves.join(","));
    params.set("depth", String(config.depth));
    params.set("multipv", String(config.multiPv));

    const id = ++seq;
    status("requesting");
    try {
      const response = await fetch(`${API}?${params}`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (id !== seq) return;
      if (!response.ok) throw new Error(`hint ${response.status}`);
      const data = await response.json();
      if (id !== seq) return;
      warnedOffline = false;
      overlay.draw(data);
      status(`drawn:${data.lines?.length ?? 1}`);
    } catch (error) {
      if (id !== seq) return;
      overlay.clear();
      overlay.draw({ error: true, message: "localhost blocked" });
      status(`fetch-failed:${String(error?.name || error).slice(0, 40)}`);
      if (!warnedOffline) {
        warnedOffline = true;
        console.warn("Kibitz: hint server unreachable. Is `npm start` running on localhost:4173, and is localhost access allowed for lichess.org?");
      }
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(tick, 150);
  }

  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  globalThis.__kibitzDriver = {
    tick,
    refresh: () => {
      lastKey = "";
      schedule();
    },
  };

  schedule();
})();
