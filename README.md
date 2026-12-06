# Kibitz

A friendly chess coach. It shows the engine's best moves as arrows, right on
the board you're already playing on.

Two ways to use it:

## 1. The lichess extension

The point of the project. You play a friendly game on lichess.org or
chess.com; green numbered arrows show your best moves over the real board,
and the engine runs on your machine.

### Install (Helium / Chrome, one time)

The recommended path is the interactive installer:

```
./scripts/setup.sh
```

It checks Node, installs dependencies, builds both content scripts, and can
add Maia 1 and Maia 3. It never needs root. The menu also has a Doctor, a
server start option, and a guarded repair/reset path. Logs go to
`/tmp/kibitz-setup-*.log`. Use `./scripts/setup.sh --help` for non-interactive
flags.

Manual fallback:

1. Keep the coach server running: `npm start` (it hosts Stockfish).
2. Open `chrome://extensions` and turn on Developer mode.
3. Click "Load unpacked" and pick the `extension/` folder.
4. Play on lichess or chess.com. A small "K" button appears on the board.

After editing `overlay.js` or `extension/driver.js`, rebuild with
`npm run build:ext` and press the reload button on the extension card.

### If no arrows appear

- Keep the server running: `npm start`.
- Allow local network access when the browser asks ("Access other apps and
  services on this device"). Without it the lichess page cannot reach
  `localhost:4173`; the overlay then shows a `localhost blocked` chip.
- The K panel shows the loaded build version. If it does not match what you
  just built, reload the extension and refresh the tab.

### Performance notes

- The page mutates constantly (clocks, chat), so the overlay only reacts to
  changes on the board itself, and caches board/FEN lookups between changes.
- Each tab tags its hint requests with a client id and sequence number. A
  newer request cancels the running search for that tab, so the engine always
  works on the latest position.
- Arrows are drawn at depth 8 first, then replaced by the configured depth.
- Hint responses are cached by the browser and the server, so revisiting a
  position is instant.

### Reliability

- The server rejects impossible positions before they reach Stockfish (the
  WASM engine aborts on those), including adjacent kings and positions where
  the side that just moved is still in check.
- If the engine process does die, the server fails pending searches and
  starts a fresh engine within about a second.
- A search that stops answering is stopped by a watchdog instead of blocking
  every later hint.
- A mid-animation board read is never cached, so a move cannot leave the
  overlay stuck on a half-moved position until a reload.

### Moving the panel

Drag the "K" button anywhere on the board; the settings panel follows it and
the position is remembered. Clicking without dragging opens the panel.

The panel also shows win odds for the current analysis (lichess's
winning-chances curve) plus the eval score, next to the usual settings.

### Analysis vs live games

On a live game the overlay coaches your side only (and the opponent's too if
you turn that on). On analysis boards and finished-game review it coaches
whoever is to move, since there is no "your turn" there.

In a live game the side to move comes from the running clock, which is more
reliable than the last-move highlights. The coached side is remembered per
game, so flipping the board does not silently switch who gets hints. The
Coach setting can still force White or Black.

### How it fits together

- `overlay.js` draws on the board: ranked green arrows with number badges,
  a matching ranked list, the eval chip, and the settings panel. It reads the
  shown position from the page (FEN field on analysis pages, the board's own
  pieces and last-move squares on game pages).
- `extension/driver.js` watches the board and asks the local server for a
  hint whenever the position changes.
- `server.js` hosts Stockfish (WASM in Node) behind `/api/hint`.
- `extension/content.js` is generated: `overlay.js` + `driver.js`.

Settings live behind the "K" button on the board:

- Top moves: 1 to 5 (default 3). Arrow 1 is the brightest and thickest, and
  the number badge tells the arrows apart.
- Engine: Stockfish Lite (small network, fast), Stockfish Full (the 95 MB
  network, stronger), Maia 1100 to 1900 (human-like), or Maia 3 5M / 23M /
  79M (newer human-like transformer).
- Opponent hints: off by default, so the board stays clean during their turn.
- Depth: engine depth (default 12). Maia 1 uses one node and Maia 3 uses a
  fixed policy pass, so depth does not apply there.
- Coach: Auto, White or Black.

The same settings are in the toolbar popup, which opens when you click the
Kibitz icon. The popup, the K panel and every open tab sync through
`chrome.storage`, and the chosen engine is switched on the local server.

### chess.com

chess.com has a separate content script built from
`extension/chesscom-overlay.js` and `extension/chesscom-driver.js`, so the
site logic stays isolated from lichess. It reads the `wc-chess-board` piece
classes and the chess.com move list for the side to move and en passant.

Every feature is the same: numbered arrows, odds, draggable K panel, engine
selection including Maia 3 ratings, opponent hints, coach color and depth.
Live chess.com games coach your side; analysis pages coach whoever is to
move. If the browser asks for local network access on chess.com, allow it so
the page can reach the local server.

### Maia engines

Maia is lc0 plus one network per rating, trained on human games. It gives
human-like moves rather than engine-perfect ones. Set it up once:

```
npm run setup:maia
```

That downloads OpenBLAS into `engines/deps`, builds lc0 locally without
root, and fetches the nine Maia networks into `engines/maia`. Then pick
Maia 1500, or any rating from 1100 to 1900, in the toolbar popup or the K
panel. The `engines/` folder is gitignored; the setup script recreates it.

Maia runs at one node, which is the intended operating point, so the depth
setting does not apply. The CPU backend uses the OpenBLAS copy in
`engines/deps`.

### Maia 3

Maia 3 is a rating-conditioned transformer from the same lab. It predicts
human moves for a chosen rating and runs through a small Python/PyTorch UCI
engine. Set it up once:

```
npm run setup:maia3
```

This creates a Python 3.12 venv in `engines/maia3-venv`, installs CPU
PyTorch and the maia3 package, and caches the 5M, 23M and 79M checkpoints in
`engines/maia3-hf`. Then choose Maia 3 5M, 23M or 79M in the popup or K
panel and set the Maia 3 rating from 600 to 2600. Depth does not apply.

The 5M model is the fastest on CPU; 79M is the most accurate. Maia 3 uses
the current position, with its transformer history padded by that position,
because live lichess boards do not expose the full move list. Analysis pages
use the FEN field. Its eval chip is derived from the model's WDL head, not a
search evaluation, so treat it as a human-outcome estimate rather than a
Stockfish score.

The toolbar popup also exposes Maia 3 sampling:

- Temperature: 0 is deterministic and picks the most likely human move.
  Above 0 samples from the policy, so the primary arrow can vary.
- Top P: nucleus sampling. It keeps the smallest set of moves whose
  probabilities add up to P, then samples from that set. Lower values cut
  the unlikely tail; 1.0 keeps every move. It only applies when temperature
  is above 0.

Changing either setting takes effect on the next hint without restarting the
engine. When temperature is above 0, the sampled move becomes the primary
arrow, and the remaining arrows are the top policy alternatives.

They are also available as an API, persisted in the tab's localStorage:

```js
__kibitzOverlay.configure({ multiPv: 2, showOpponent: true, depth: 10, engine: "full" })
```

`myColor` defaults to `"auto"`, which follows the board orientation (i.e.
your color in a game).

### The no-install alternative

The same overlay can be injected into a lichess tab through opencode browse
without the extension. The catch: it disappears on reload. The extension is
the version that stays.

## 2. The standalone coach board

A local board for playing a friend on one screen, with the same engine
feedback: best-move arrow, move verdicts (Best, Good, Inaccuracy, Mistake,
Blunder), eval rail and notation.

Open http://localhost:4173 after `npm start`.

## The hint API

`server.js` also hosts Stockfish (WASM, in Node) behind:

```
GET /api/health
GET /api/engines
GET /api/engine?name=lite|full|maia-1500|maia3-5m
GET /api/hint?fen=<fen>&depth=12&multipv=3&engine=lite|full|maia-1500|maia3-5m&elo=1500&temperature=0&topP=1
GET /api/hint?moves=e4,e5,Nf3&depth=12&multipv=3&engine=lite|full|maia-1500|maia3-5m&elo=1500&temperature=0&topP=1
```

It returns the FEN, side to move, and ranked lines with SAN, eval and the
best move. `engine` selects Stockfish Lite, Stockfish Full, a Maia 1 rating,
or a Maia 3 model, and switches the server's engine process if needed.
`elo` sets the Maia 3 rating (Maia 1 and Stockfish ignore it). `/api/health`
reports the active engine and whether it is ready. `/api/engines` lists every
engine and whether its files are installed.

## Layout

- `server.js` - static files + Stockfish hint API
- `overlay.js` - lichess board overlay: position reading, arrows, settings
- `extension/` - the MV3 extension (`manifest.json`, `driver.js`, generated `content.js`)
- `extension/chesscom-overlay.js`, `extension/chesscom-driver.js` - chess.com adapter, built into `chesscom-content.js`
- `extension/popup.html`, `popup.css`, `popup.js` - the toolbar popup
- `extension/icons/` - toolbar and store icons
- `scripts/build-extension.mjs` - concatenates `overlay.js` + `driver.js`
- `coach.js` - in-page Stockfish worker + auto-update loop (no-install injection)
- `app.js`, `index.html`, `styles.css`, `engine.js` - the standalone coach board

## Good next steps

- Verdict for your own moves on lichess too (not just the best-move arrows).
- Play against the coach at a reduced skill level.
- Explain why a move is bad (pin, hanging piece, missed tactic).
- Save or export the game as PGN.
