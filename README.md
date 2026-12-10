# Realm of Clans

A fast, cartoonish real-time strategy game that runs in the browser. Gather food, wood, gold and stone. Build up your town, advance through the ages and raise an army. Then beat computer opponents or friends who join with a room code.

See [docs/PRD.md](docs/PRD.md) for the full design.

## Play
- **Single player:** choose the number of computer opponents (1–7), the difficulty, the map, and the mode. **Standard** is a 30–45 min match. **Chill** is an endless sandbox with peaceful or friendly AI and autosave.
- **Multiplayer:** *Host Game* gives you a 6-character code and an invite link. Friends click *Join Game* and enter the code. Connections are peer-to-peer over WebRTC, signalled through public Nostr relays, so no server is needed.
- **Phones and tablets:** tap to select, then tap the ground, a resource or an enemy to give an order. Drag to move the map and pinch to zoom. Hold, then lift, to do what a right-click does; hold, then drag, to box-select. The ▾ tab hides the command panel. Landscape works best. On iPhone, *Share → Add to Home Screen* gives you full screen.
- Press **F10** (or the ☰ button) in a game and choose *Help* to see the controls.

## Develop
```bash
npm install
npm run dev        # local dev server
npm test           # determinism + AI economy tests
npm run build      # production build into dist/
```
Add `?local` to the URL to test multiplayer between tabs of the same browser over BroadcastChannel.

## Deploy
Pushing to `main` runs `.github/workflows/deploy.yml`, which builds the game. The built game goes to the `gh-pages` branch. Turn Pages on once in **Settings → Pages**: choose *Deploy from a branch*, then branch `gh-pages`, folder `/ (root)`.
