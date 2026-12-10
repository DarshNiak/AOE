# Product Requirements Document — Browser RTS (working title: **"Realm of Clans"**)

| Field | Value |
|---|---|
| Document status | Draft v0.1 |
| Date | 2026-12-10 |
| Platform | Desktop web browser (Chrome, Edge, Firefox, Safari — latest 2 versions) |
| Hosting | Static site on GitHub Pages |
| Genre | Real-time strategy (RTS): economy, base building, armies |
| Reference | Classic historical RTS games such as *Age of Empires II* (mechanics and UX conventions only) |

> **Originality note.** The game uses the well-known mechanics of the RTS genre (villagers, gathering, ages, unit counters). Its name, factions, art, sound, music, maps and UI artwork are all original. No assets, names, icons or text from *Age of Empires* or any other game are used. "Realm of Clans" is a placeholder title; run a trademark search before launch.

---

## 1. Vision

A historical-fantasy RTS that runs in a browser tab with no install. It keeps the core loop of classic RTS games (gather, build, advance, fight) but squeezes a full match into **30–45 minutes**, and adds a relaxed **Chill mode** for players who want to build without pressure.

**One-line pitch:** "The classic RTS game you grew up with, in your browser, in a lunch-break-sized match. Send a 6-letter code to a friend and play."

### 1.1 Goals

1. Fast matches: standard 1v1 ends in 30–45 minutes (the reference genre takes 60–120).
2. Fast does **not** mean hard: fewer, clearer decisions per minute; automation where the reference genre asks for busywork.
3. Runs smoothly on a mid-range laptop browser (target 60 FPS with ~300 units on screen).
4. Multiplayer with no backend server: the host shares a code and friends join.
5. Two modes: **Standard** (competitive, realistic) and **Chill** (endless, forgiving).

### 1.2 Non-goals (v1)

- Mobile and touch support (later).
- Ranked matchmaking, accounts, leaderboards (needs a server).
- Campaign and story missions.
- Multiple asymmetric civilizations (v1 has one faction with colour variants; see §15).
- Naval units and water combat.
- Map editor.

### 1.3 Target players

| Persona | Wants | Mode |
|---|---|---|
| **Nostalgic veteran** (25–40) | The classic RTS feel, but has only 45 minutes | Standard vs AI or friends |
| **Casual builder** | Build a pretty town, little or no fighting | Chill |
| **Friends group** | Quick LAN-party feel over the internet | Standard / Chill multiplayer via code |

---

## 2. Core gameplay loop

```
Gather resources ──► Build/train ──► Advance age ──► Build army ──► Attack / defend
      ▲                                                                 │
      └─────────────────── expand, rebuild, repeat ◄────────────────────┘
```

### 2.1 Match flow (Standard mode, 1v1, target times)

| Phase | Time | What the player does |
|---|---|---|
| **Opening** | 0:00–3:00 | 2 villagers + Townhall. Queue villagers, gather food/wood, build first houses. Scout the map. |
| **Age I – Settlement** | 3:00–9:00 | Lumber camp, mining camp, mill, first Barracks. 15–20 villagers. Light raiding possible. |
| **Age II – Township** | 9:00–20:00 | Archery range, stable, blacksmith, towers, walls. First real fights. 25–35 villagers. |
| **Age III – Kingdom** | 20:00–40:00 | Siege workshop, Keep, elite upgrades. Large battles, pushes on enemy bases. |
| **End** | ~30–45 min | One side loses all Townhalls and production buildings, or resigns. |

---

## 3. Resources & economy

### 3.1 Resources

| Resource | Source on map | Gathered by | Main use |
|---|---|---|---|
| **Food** | Berry bushes, wild animals (deer, boar), **Farms** (built) | Villager → Forager / Hunter / Farmer | Villagers, infantry, age-up |
| **Wood** | Trees, forests | Villager → Woodcutter | Buildings, archers, farms, siege |
| **Stone** | Rock deposits | Villager → Stone miner | Walls, towers, Townhall, Keep |
| **Gold** | Gold deposits | Villager → Gold miner | Advanced units, upgrades, age-up |

### 3.2 How gathering works

1. The player selects one or more villagers and **right-clicks a resource** (tree, rock, gold, bush, animal, farm). The villager switches job automatically (icon and tool change: axe, pickaxe, basket, bow, hoe).
2. The villager gathers until it carries **10 units**, walks to the **nearest drop-off building**, deposits, and returns. The loop continues with no further input.
3. When a resource node runs out, the villager auto-moves to the nearest node of the same type within 8 tiles; otherwise it becomes **idle**.
4. **Drop-off buildings:** Townhall (all), Lumber Camp (wood), Mining Camp (stone, gold), Mill (food).
5. **Rally points** on Townhall can target a resource: newly trained villagers go straight to work.

### 3.3 Fast-pace economy changes vs the reference genre

| Mechanic | Reference genre | This game | Why |
|---|---|---|---|
| Villager train time | ~25 s | **12 s** | Faster economy ramp with only 2 starting villagers |
| Gather rate | ~0.3–0.4/s | **~0.6/s** (wood/food), **0.45/s** (stone/gold) | Shorter matches |
| Farms | Must be reseeded manually | **Auto-reseed** (toggle, costs wood) | Removes busywork |
| Idle villagers | Find manually | **Idle-villager button + auto-resume** to nearest similar task | Easy management |
| Population cap | 200 | **100** (Standard), 150 (Chill) | Shorter games, better browser performance |
| Age-up time | 130–190 s | **60–90 s** | Pace |

### 3.4 Starting conditions

| Item | Standard | Chill |
|---|---|---|
| Villagers | 2 | 2 |
| Townhall | 1 (pop +5) | 1 (pop +5) |
| Scout | 1 | 1 |
| Food / Wood / Stone / Gold | 250 / 250 / 150 / 100 | 500 / 500 / 300 / 300 |

### 3.5 Optional: Market

From Age II: trade one resource for another at a rate that worsens with use (anti-abuse). Helps late-game when the map runs out of a resource.

---

## 4. Buildings

Costs are starting values for balance testing (W = wood, S = stone, G = gold, F = food).

| Building | Age | Cost | Build time | Function |
|---|---|---|---|---|
| **Townhall** | I (start) | 275W 100S | 90 s | Trains villagers, drop-off for all, pop +5, age-up research, fires arrows when garrisoned |
| **House** | I | 25W | 15 s | Pop +5 |
| **Lumber Camp** | I | 75W | 20 s | Wood drop-off, wood upgrades |
| **Mining Camp** | I | 75W | 20 s | Stone/gold drop-off, mining upgrades |
| **Mill** | I | 75W | 20 s | Food drop-off, farm upgrades |
| **Farm** | I | 50W | 10 s | Infinite food (slow), auto-reseed |
| **Barracks** | I | 125W | 30 s | Infantry |
| **Palisade Wall** | I | 2W / tile | 3 s / tile | Cheap wall |
| **Watch Tower** | II | 100W 100S | 40 s | Defence, garrison 3 |
| **Stone Wall / Gate** | II | 5S / tile; gate 30S | 5 s / tile | Strong wall; gate opens for own units only |
| **Archery Range** | II | 150W | 30 s | Ranged units |
| **Stable** | II | 150W | 30 s | Cavalry |
| **Blacksmith** | II | 150W | 30 s | Attack/armour upgrades |
| **Market** | II | 175W | 35 s | Resource trading |
| **Siege Workshop** | III | 200W | 40 s | Rams, catapults |
| **Keep** (castle-like stronghold) | III | 500S | 120 s | Strong defence, trains elite unit, garrison 10 |
| **Temple** | III | 175W | 35 s | Healer unit |

**Placement rules:** grid-based (1×1 to 4×4 tiles), green/red ghost preview, cannot overlap units, resources or other buildings; walls are drag-placed. Several villagers can work on one building to speed it up (diminishing returns).

---

## 5. Units

### 5.1 Unit list

| Unit | Building | Age | Cost | Role |
|---|---|---|---|---|
| **Villager** | Townhall | I | 50F | Gather, build, repair |
| **Scout** | Townhall (start) / Stable | I | 80F | Fast, vision, weak |
| **Militia → Swordsman** | Barracks | I → II | 60F 20G | All-round infantry |
| **Spearman → Pikeman** | Barracks | II → III | 35F 25W | Anti-cavalry |
| **Archer → Longbowman** | Archery Range | II → III | 25W 45G | Ranged, anti-infantry |
| **Skirmisher** | Archery Range | II | 25F 35W | Anti-archer, cheap |
| **Light Rider** | Stable | II | 80F | Raider, anti-archer |
| **Knight** | Stable | III | 60F 75G | Heavy cavalry |
| **Ram** | Siege Workshop | III | 160W 75G | Anti-building |
| **Catapult** | Siege Workshop | III | 135W 135G | Ranged area damage, anti-group/building |
| **Healer** | Temple | III | 100G | Heals nearby units |
| **Champion** (elite unit) | Keep | III | 70F 50G | Strong infantry, limited by pop cost 2 |

### 5.2 Counter system (rock-paper-scissors)

```
 Spearman ──beats──► Cavalry ──beats──► Archers ──beats──► Infantry(slow)
     ▲                                                          │
     └─────────────── Swordsman beats Spearman ◄────────────────┘
 Skirmisher beats Archers  •  Ram beats Buildings  •  Catapult beats massed units
```

Damage = `attack + bonus_vs_target_class − armour`, minimum 1. Shown in the tooltip ("Strong vs: Cavalry, Weak vs: Archers") so new players learn counters without a wiki.

### 5.3 Unit behaviour

- Stances: Aggressive (default), Defensive, Stand Ground, No Attack.
- Formations: Line, Box, Spread (simple; auto-selected when moving groups).
- Attack-move (A + click), patrol, garrison, delete.
- Villagers flee from attackers and auto-garrison when the **Town Bell** is rung (button on Townhall); "All clear" sends them back to work.

---

## 6. Ages & technology

Three ages (the reference genre has four) to fit the 30–45 minute window.

| Age | Requirement | Cost | Time | Unlocks |
|---|---|---|---|---|
| **I – Settlement** | Start | — | — | Basic eco, Barracks, palisades |
| **II – Township** | 2 Age I buildings | 400F | 60 s | Ranged, cavalry, towers, stone walls, Blacksmith, Market |
| **III – Kingdom** | 2 Age II buildings | 700F 400G | 90 s | Siege, Keep, Temple, unit upgrades |

**Upgrades** (about 20 in total, kept small on purpose):
- Economy: Double-bit Axe (+15% wood), Gold Mining (+15%), Stone Mining (+15%), Heavy Plough (+farm food), Wheelbarrow (+carry, +villager speed).
- Military (Blacksmith): Melee attack I/II, Ranged attack I/II, Infantry armour I/II, Cavalry armour I/II.
- Defence: Masonry (+building HP), Fletching for towers.
- Unit lines: Militia→Swordsman, Spearman→Pikeman, Archer→Longbowman.

The visuals change by age: buildings get stone foundations, then banners and stonework.

---

## 7. Map generation

### 7.1 Requirements

- A new map is generated from a **seed** at match start (the same seed gives the same map; seeds are shareable).
- Map sizes: Small (2 players, 96×96 tiles), Medium (4 players, 128×128), Large (6–8 players, 160×160).
- Map types for v1: **Grassland** (open), **Forest Valley** (dense woods, chokepoints), **Highlands** (hills and cliffs). Stretch: random type.

### 7.2 Algorithm

1. **Terrain:** layered simplex noise → height and moisture → biome per tile (grass, dirt, forest, hill, shallow water used as an obstacle, cliff).
2. **Player starts:** spread evenly on a ring around the centre (angle jitter ±10°) so distances are fair; minimum distance enforced.
3. **Guaranteed start resources** placed within 12 tiles of each Townhall, for every player alike:
   - 1 forest patch (~60 trees) + 2 small groves
   - 1 berry patch (6 bushes)
   - 4 deer + 1 boar
   - 1 gold mine (7 deposits) + 1 stone mine (5 deposits)
4. **Contested resources:** extra gold and stone in the middle and between players (Poisson-disc sampling) to draw players into conflict.
5. **Validation pass:** flood-fill checks every start can walk to every other start; resource totals per player stay within ±5%; otherwise regenerate with seed+1.

### 7.3 Resource amounts (per node)

| Node | Amount |
|---|---|
| Tree | 100 wood |
| Berry bush | 125 food |
| Deer / Boar | 100 / 300 food |
| Gold deposit | 600 gold |
| Stone deposit | 350 stone |

Chill mode: amounts ×2, and depleted forests slowly regrow (resources never fully run out).

### 7.4 Fog of war

- **Black** (unexplored), **grey fog** (explored, last seen state), **visible** (in line of sight).
- Chill mode option: "Revealed map".

---

## 8. Game modes

### 8.1 Standard mode ("Realistic")

- Full rules above; win by **conquest** (destroy all Townhalls, Keeps and production buildings of every enemy) or enemy resignation.
- Optional **match timer** (45 min): when time runs out, the highest score wins (score = military + economy + technology).
- AI difficulty: Easy, Normal, Hard, Brutal.
- Optional **Peace time**: 0 / 5 / 10 minutes with no attacks allowed.

### 8.2 Chill mode

| Setting | Chill behaviour |
|---|---|
| Time | No timer, endless |
| Starting resources | Doubled |
| Resource nodes | Doubled, forests regrow |
| Pop cap | 150 |
| AI behaviour | **Peaceful** (builds its own city, never attacks), or **Friendly rival** (small raids every 8–10 min, warns 30 s before) |
| Default peace time | 15 minutes |
| Game speed | Player can set 0.5× / 1× / 1.5× / 2× (single player only) |
| Saving | Autosave every 2 min; continue later (single player) |
| Extras | City score, cosmetic day/night cycle, "Builder goals" (e.g. "Build 10 farms", "Reach 80 pop") |
| Win condition | None required; player may still choose to defeat the AI |

### 8.3 Lobby settings (both modes)

Map type, map size, seed (random or custom), number of AI opponents (**1–7**, total players ≤ 8), AI difficulty per slot, teams (free-for-all or teams), starting age, peace time, reveal map, game speed.

---

## 9. Computer opponent (AI)

### 9.1 Requirements

- Uses the **same rules and resources** as the player (no cheating) on Easy to Hard. Brutal gets a +30% gather bonus, stated clearly in the lobby.
- Each AI plays under fog of war (it only knows what it has scouted).
- The player chooses the number of AIs in the lobby.

### 9.2 Architecture

Layered AI, run inside the simulation so it stays in sync in multiplayer:

| Layer | Runs every | Responsibility |
|---|---|---|
| **Strategy** | 10 s | Choose plan: boom (economy), rush, defend, age-up, attack wave. Utility scores from game state. |
| **Economy manager** | 2 s | Target villager split (e.g. 40% food, 35% wood, 15% gold, 10% stone, shifting by age), houses before pop cap, drop-off camps near resources. |
| **Build manager** | 2 s | Build-order scripts per difficulty (data files), building placement with a simple base-layout template. |
| **Military manager** | 1 s | Train counters to scouted enemy units, gather army at rally point, launch attack waves, retreat when losing, defend base. |
| **Tactics** | 0.5 s | Focus-fire weak units, pull archers back, target villagers and siege when raiding. |

### 9.3 Difficulty tuning

| Difficulty | First attack (Standard) | Reaction time | Micro | Build order |
|---|---|---|---|---|
| Easy | ~16 min, small | 3 s | None | Loose, idle villagers |
| Normal | ~12 min | 1.5 s | Basic | Standard |
| Hard | ~9 min, raids earlier | 0.5 s | Good | Optimised |
| Brutal | ~7 min | 0.3 s | Good | Optimised + bonus |

AIs also attack each other in free-for-all, so the player is not always the only target.

---

## 10. UI / UX

The UI follows the conventions players know from classic RTS games so veterans feel at home, with original artwork.

### 10.1 Screen layout

```
┌──────────────────────────────────────────────────────────────────────────┐
│ 🍖 Food 250 │ 🪵 Wood 250 │ 🪨 Stone 150 │ 🪙 Gold 100 │ 👥 4/10 │ Age I │ ⏱ 05:12 │ ☰ │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│                     GAME VIEW (isometric map)                            │
│                                                                          │
│                                                     [ Idle villager: 2 ] │
├───────────────────────┬──────────────────────────────┬───────────────────┤
│  COMMAND GRID (3×5)   │  SELECTION PANEL              │   MINIMAP         │
│  [Build][Gather][Stop]│  Portrait, name, HP bar,      │   (diamond,       │
│  [Garr.][Del ][Bell ] │  attack/armour/carry,         │   click to jump,  │
│  hotkey letters shown │  queue (training 1/5 ▓▓░░)    │   ping on alert)  │
└───────────────────────┴──────────────────────────────┴───────────────────┘
```

### 10.2 Key UX requirements

- **Top bar:** resources, population (turns red at the cap), current age, clock, menu, **villager count per resource** shown on hover.
- **Bottom-left command grid** with hotkeys printed on each button; disabled buttons explain why in the tooltip ("Needs Age II", "Not enough wood").
- **Selection:** click, drag-box, double-click selects all of that type on screen, Shift adds, Ctrl+1–9 control groups.
- **Right-click is the smart command:** move / gather / attack / build / garrison depending on target.
- **Minimap:** units as dots in player colours, attack pings, click to jump, right-click to send units.
- **Alerts:** "You are under attack" with sound and minimap ping; Space jumps to the last alert.
- **Idle villager button** (hotkey `.`) and idle military button (`,`).
- **Build queue** up to 5 per building, shift-click queues 5.
- **Camera:** edge-scroll, WASD/arrow keys, middle-mouse drag, mouse-wheel zoom (3 levels).
- **Hotkey scheme:** grid layout (Q W E R T / A S D F G / Z X C V B) and a classic-letter option.
- **Tutorial:** 5-minute interactive tutorial (gather, build, train, fight) plus contextual hints in the first game.
- **Accessibility:** colour-blind-safe player colours with patterns on banners, UI scale 80–150%, remappable keys, subtitles for voice lines.

### 10.3 Menus

Main menu → Single player / Host multiplayer / Join with code / Tutorial / Settings / Credits.
Lobby → slots (Human / AI difficulty / Open / Closed), colour, team, game settings, chat, **Ready** button, **Start** (host only).
In-game menu → Pause (single player, or host with vote in multiplayer), Save (single player), Settings, Resign.
End screen → Victory/Defeat, timeline graph, stats (resources gathered, units killed, age-up times), "Play again".

---

## 11. Graphics & audio

### 11.1 Art direction

- **Style:** stylised, slightly cartoonish **2D isometric** (2:1 diamond tiles). Saturated but soft colours, clear silhouettes, chunky readable units. Think hand-painted board game rather than photo-realistic.
- **Why 2D isometric sprites instead of 3D:** the best performance in browsers, very large unit counts, small downloads, and the classic RTS look.
- **Readability first:** each unit type is recognisable by silhouette at the closest zoom level; team colour on banners, shields and tunics.
- **"Mesmerising" details** (cheap but satisfying): swaying trees, chopping chips, dust on construction, smoke from chimneys, falling-tree animation, coins popping up at drop-off, water shimmer shader, gentle day/night tint in Chill mode, satisfying building "pop" on completion.

### 11.2 Technical art specs

| Item | Spec |
|---|---|
| Tile size | 64×32 px (base), rendered at 1× and 2× (HiDPI) |
| Unit sprites | 5 directions drawn, 3 mirrored = 8 directions; idle, walk, work, attack, die |
| Team colour | Palette-swap shader on a mask channel (one sprite sheet for all players) |
| Atlases | Packed texture atlases (≤ 4096² per sheet), WebP with PNG fallback |
| Asset pipeline | Option A: rendered from simple low-poly 3D models into sprites (consistent angles, easy to add frames). Option B: hand-drawn. Prototype uses CC0 placeholder art. |
| Total download | < 25 MB first load, cached by service worker |

### 11.3 Audio

- Original music: calm medieval-folk loops for building, drums layered in when combat starts (adaptive music).
- SFX: chopping, mining, construction, unit acknowledgements in an invented language (no real-language voice cost, and charming).
- Volume sliders per channel.

---

## 12. Multiplayer

### 12.1 Constraint

GitHub Pages serves **static files only**: there is no game server. Players connect **directly browser to browser** using **WebRTC data channels**.

### 12.2 Connection flow ("join with a code")

```
Host                         Signalling (free, public)            Guest
 │  Click "Host game"                                                │
 │  Generate room code "KX7-P2Q" ──► register peer id ──►            │
 │  Show code + "Copy invite link"                                   │
 │                                         ◄── Guest enters code ────│
 │  ◄────────── WebRTC offer/answer/ICE exchanged via signalling ───►│
 │  ═════════════ direct P2P data channel established ══════════════ │
 │  Lobby sync, chat, start game                                     │
```

- **Room code:** 6 characters, no ambiguous letters (no 0/O, 1/I). Invite link form: `https://<user>.github.io/<repo>/#join=KX7P2Q`.
- **Signalling options** (no own server needed), in order of preference:
  1. **Trystero** — uses public BitTorrent trackers / Nostr relays / MQTT brokers for signalling; no account needed.
  2. **PeerJS** with its free public PeerServer.
  3. Fallback: manual copy-paste of the offer/answer text (always works, ugly).
- **NAT traversal:** public STUN servers. About 10–20% of player pairs (strict corporate or mobile NAT) need a **TURN relay**; v1 uses a free-tier TURN provider set in config, and shows a clear "Can't connect directly" message with tips when it fails.
- **Topology:** star — every guest connects to the host; the host relays commands. Max 8 players.

### 12.3 Netcode model: deterministic lockstep

RTS games have hundreds of units, so they send **player commands**, not unit positions.

- The simulation runs in fixed **turns of 100 ms** (10 turns/s); rendering interpolates at 60 FPS.
- Each command (e.g. "units 12,13 gather tree 884") is scheduled to execute **2 turns in the future** (~200 ms input delay, hidden by instant click feedback and acknowledgement sounds).
- The host collects all players' commands for a turn and broadcasts the bundle; every client runs the same simulation.
- **Determinism rules:** integer / fixed-point math in the simulation (no floating point in game logic), seeded PRNG, stable iteration order, no `Math.random()` or `Date.now()` in the sim. The AI runs inside the deterministic sim, so all clients compute the same AI decisions.
- **Desync detection:** state checksum every 50 turns; on mismatch, log both states and end the match with a report (debug builds dump state for comparison).
- **Lag handling:** if a player's commands are late, the game pauses briefly with "Waiting for player…"; after 30 s the host can drop them (their units become an AI or are removed, host's choice).
- **Host leaves:** v1 ends the match (host migration is a stretch goal).
- **Bandwidth:** < 5 KB/s per player.
- **Anti-cheat:** none beyond lockstep checks (this is a friends game; lockstep already prevents most state hacks). Map-hack is possible and accepted for v1.

### 12.4 Multiplayer + AI mix

The lobby allows any mix: e.g. 2 humans vs 3 AIs, team games humans+AI vs AIs.

---

## 13. Technical architecture

### 13.1 Stack

| Layer | Choice | Reason |
|---|---|---|
| Language | **TypeScript** | Type safety for a large codebase |
| Build | **Vite** | Fast dev, static output suited to GitHub Pages |
| Rendering | **PixiJS v8** (WebGL / WebGPU) | Fast 2D batching, sprite atlases, filters |
| Simulation | Custom **ECS** (entity-component-system) on typed arrays, in a **Web Worker** | Keeps 300+ units fast and keeps the UI thread free |
| Pathfinding | Grid A* with hierarchical clusters (HPA*) + **flow fields** for large group moves; local steering for unit separation | Many units moving at once |
| Networking | WebRTC via Trystero (or PeerJS) | Serverless P2P |
| Audio | Howler.js / Web Audio | Cross-browser audio |
| Storage | IndexedDB (saves, settings) | Chill mode saves |
| Offline | Service worker (PWA) | Instant reloads, single player offline |
| CI/CD | GitHub Actions → GitHub Pages | Auto-deploy on push to `main` |
| Tests | Vitest (sim, determinism), Playwright (smoke tests) | Determinism is critical |

### 13.2 Module layout

```
/src
  /sim         deterministic game logic (worker): ecs, systems, pathfinding, combat, economy, ai
  /render      PixiJS scene, camera, sprites, fog, effects
  /ui          HUD, menus, lobby (DOM/CSS over canvas)
  /net         signalling, peer connections, lockstep scheduler
  /data        units.json, buildings.json, techs.json, ai-buildorders.json  (balance in data, not code)
  /mapgen      seeded noise, placement, validation
/public/assets sprites, audio
/docs          PRD and design docs
```

### 13.3 Performance budgets

| Metric | Target |
|---|---|
| FPS | 60 at 300 units on a mid-range laptop (integrated GPU), never below 30 at 600 units |
| Sim turn | < 8 ms per 100 ms turn in the worker at 8 players |
| First load | < 6 s on 20 Mbps; repeat load < 2 s |
| Memory | < 500 MB |

Techniques: sprite batching, culling off-screen objects, fog rendered to a low-res texture, LOD (simplified animations at far zoom), object pooling, spatial hash for unit queries.

---

## 14. Save, settings, stats

- Settings saved locally: graphics quality (Low/Medium/High), UI scale, hotkeys, audio volumes, edge-scroll speed.
- Single player save/load (manual + autosave). Multiplayer games are not saved in v1.
- Local profile stats: games played, wins per difficulty, fastest win.
- Replays (stretch): lockstep makes replays cheap — store the seed and command log.

---

## 15. Content roadmap after v1

- Factions with small bonuses and one unique unit each (e.g. Highland clans, Desert traders, River kingdom) — original, not historical-civilisation copies.
- Naval maps and units.
- Relic-style capture objective and a Wonder-style victory.
- Mobile/touch controls.
- Ranked play (would need a small backend).
- Map editor and custom scenarios.

---

## 16. Milestones

| # | Milestone | Content | Exit criteria |
|---|---|---|---|
| **M0** | Setup (1 wk) | Repo, Vite + TS + PixiJS, GitHub Actions deploy to Pages, ECS skeleton | Empty map renders on the Pages URL |
| **M1** | Core sim (3 wk) | Seeded map gen, camera, selection, movement, pathfinding, villagers gather & drop-off | Gather all 4 resources with 50 villagers at 60 FPS |
| **M2** | Base building (3 wk) | Placement, construction, houses/pop, Townhall training, queues, ages, upgrades, HUD | Play a solo build-up to Age III |
| **M3** | Combat (3 wk) | Military units, counters, buildings attacking, walls, fog of war, win/lose | Fight a scripted enemy base |
| **M4** | AI (3 wk) | Economy/build/military managers, Easy/Normal/Hard | Normal AI beats a new player; Hard AI attacks by ~9 min |
| **M5** | Multiplayer (3 wk) | Lockstep, determinism tests, Trystero lobby, codes, desync detection | 4-player match over the internet for 40 min with no desync |
| **M6** | Modes & polish (3 wk) | Chill mode, saves, tutorial, audio, final art, settings, accessibility | Feature complete |
| **M7** | Beta (2 wk) | Balance, performance, browser QA, bug fixing | Public link shared; targets in §17 met |

Total: ~21 weeks for one to two developers plus an artist (part-time).

**MVP cut (if time is short):** single map type, Standard mode only, 2 ages, 6 unit types, Easy/Normal AI, 2–4 players multiplayer.

---

## 17. Success metrics

| Metric | Target |
|---|---|
| Median Standard 1v1 match length (vs Normal AI) | 30–45 min |
| Tutorial completion | > 70% of new players |
| First-match completion (not quitting before the end) | > 60% |
| Multiplayer connection success | > 85% of join attempts |
| Desync rate | < 1% of multiplayer matches |
| Crash/error rate | < 1% of sessions (logged locally, opt-in reporting) |
| Returning players (play a 2nd match within 7 days) | > 35% |

Analytics: privacy-friendly, opt-in, no personal data (e.g. a self-hosted counter or none at all for v1).

---

## 18. Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| P2P fails behind strict NAT | Players can't join | TURN fallback, manual offer/answer fallback, clear error help |
| Free signalling services go down or change | No multiplayer | Abstract signalling behind one interface; support two providers |
| Desyncs (floating point, iteration order) | Broken multiplayer | Fixed-point math, determinism test suite running the same game twice and comparing checksums in CI |
| Browser performance with many units | Lag | Worker sim, batching, pop cap 100, perf budgets tested in CI |
| Pathfinding jams in chokepoints | Frustration | Flow fields + local avoidance, units can push idle allies |
| Too close to the reference game (IP) | Legal | Original name, art, sound, factions; no copied assets or text; legal review of name |
| AI too weak or too strong | Poor fun | Data-driven build orders, playtests per difficulty |
| Art budget | Slow delivery | Prototype with CC0 placeholders; render sprites from low-poly 3D |

---

## 19. Open questions

1. Final game name and setting (pure historical vs light fantasy)?
2. One faction for v1, or 2–3 factions with small bonuses?
3. Should Brutal AI have economic bonuses, or stay fair and just play better?
4. Is a TURN relay with a monthly cost acceptable, or free tier only?
5. Should Chill mode allow multiplayer co-op (players vs peaceful AI, building together)?
6. Hotkey default: grid layout or letter-based?
7. Art pipeline: 3D-rendered sprites or hand-painted?
