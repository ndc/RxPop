# RxPop

A small god game in the browser. You shape the land of an island so your people
can settle and grow, spend the mana they give you on divine powers, and try to
outlast a rival god doing the same. Every god, yours included, can also be played
by a JavaScript script (see [Scripting](docs/scripting.md)).

## Running it

```sh
npm install
npm run dev
```

Then open the address Vite prints (usually http://localhost:5173).

### Online games

To play a friend over the internet, run the small game server too, and host
or join from **Play online against a friend** on the start menu. See
[Online games](docs/online.md) for trying it locally and for putting it on a
Linux server with nginx.

## How to play

### The goal

Two tribes share the island: yours and the rival's. The game ends when only one
tribe is left. Keep your people alive and growing, and the rival's shrinking.

### Starting a game

On the start menu pick the island size, the shape of the land and a seed (🎲 picks
a new one; the same seed always gives the same island), then the rival god, and
press **Start**. Saved games appear under **Continue a saved game**.

### How your tribe grows

- Your people walk the island as **walkers**. When a walker finds **flat land**
  it settles and builds a house there.
- **The more flat land around a building, the bigger it grows**, and bigger
  buildings hold more people and have children faster. When a building is full,
  some people move out as new walkers to settle elsewhere.
- **People living in buildings make mana** (walkers don't). You start with 50
  mana and can hold up to 500. The HUD in the top-left shows your population,
  buildings, walkers and mana, and a line for the rival.

So the core of the game is: **flatten land where your people are**, let them
build, and use the mana they give you.

### Shaping the land

With the **Shape land** tool (key **1** or **Esc**):

- **Left-click** a corner of the ground to **raise** it, **right-click** to
  **lower** it.
- It costs **1 mana for every corner that moves**; neighbouring corners move too
  to keep slopes gentle. Hover over a corner to see what raising or lowering it
  would cost.
- Raising land out of the sea makes new land; lowering it to sea level drowns it.

### Powers

Pick a power with its key or from the bar at the bottom of the screen, then
left-click where to cast it. Each selection casts once and then returns to Shape
land, so you never spend mana by accident. Right-click puts a power away
without casting. Powers you can't afford are dimmed.

| Key | Power | Mana | What it does |
|---|---|---|---|
| 2 | Beacon | 20 | Your walkers gather around it. Use it to lead your people to good land, or to the rival. Cast it on your own flag to take it down for free, and your people wander again. |
| 3 | Earthquake | 120 | Shakes the ground near the target. Flat land breaks up, so buildings there shrink or collapse. |
| 4 | Swamp | 80 | Turns open land around the target into swamp. Walkers that step in sink, and nothing can be built there. Reshaping the land drains it. |
| 5 | Flood | 400 | Lowers the whole island by one step. Low-lying land, and whoever lives on it, goes under. |

### Moving the camera

| Mouse | Keys | |
|---|---|---|
| Left-drag | W / R | Rotate |
| Right-drag | E S D F or the arrow keys | Pan |
| Wheel | Q / A or + / − | Zoom |
| | Home | Reset the view |

A *click* (press and release without moving) acts on the land; a *drag* moves
the camera. Click the minimap to jump there.

### Game controls

| Key | |
|---|---|
| P | Pause / resume |
| [ and ] | Slower / faster |
| M | Sound on / off |
| 💾 (HUD) | Save the game into a slot |

Keys follow their position on the keyboard, not the letter, so they sit in the
same place on any layout. You can rebind them; see
[`src/input/keybindings.ts`](src/input/keybindings.ts).

### Tips for your first game

- Early on, spend your mana flattening the ground right around your first
  buildings: a bigger flat patch means bigger houses and more mana.
- Small huts send out a walker more often (about every 16 s once full, versus
  every 60 s for a castle), so they spread your tribe across the island fast.
  Big buildings send out more people overall, in bigger groups, and make more
  mana. Huts help you spread early; big buildings help you grow later.
- Don't flatten everything at once. Let mana build up for a Beacon or an
  Earthquake when you need one.
- Keep an eye on the rival's population in the HUD. If it is pulling ahead,
  break up their flat land with an Earthquake or swamp the land they would
  settle on.
- Pause (P) any time to look around and plan.

### Scripting

You can hand your tribe, or the rival, to a script. Open the **⟨/⟩ Script**
panel in a game, or choose *Your script plays from the start* / *Custom script…*
on the menu. **Shift+click** (or **C** over a tile) sends a command to your
running script. The full guide is in [Scripting](docs/scripting.md).
