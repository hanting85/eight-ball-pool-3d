# 3D 8-Ball Pool (Three.js)

A realistic, browser-based **3D 8-Ball Pool** game built with **Three.js** and **Vite**.

## Features

- **Procedural 3D Pool Table & Lighting**: Detailed mahogany/walnut rails, brass corner castings & sight diamonds, woven baize felt with markings, leather-lined drop pockets, overhead billiard pendant lamp with soft shadows, and lounge floor.
- **Custom Sub-Stepped Billiards Physics**: High-frequency collision solver preventing tunneling on hard breaks, elastic ball-to-ball impacts, rounded pocket-jaw knuckles, rolling/sliding friction, and English/top/back spin.
- **Full 8-Ball Pool Rules**: Standard triangle rack, open table assignment, legal break handling, fouls (scratch, no hit, wrong group first, no rail contact), ball-in-hand placement, and win/loss detection on the 8-ball.
- **Game Modes**:
  - **vs AI** (Easy, Medium, Hard) with line-of-sight & cut-angle shot evaluation
  - **2 Players** (local pass & play)
- **Aiming & Spin Controls**: Real-time ghost-ball aiming guide with object-ball and cue-ball deflection lines, interactive English/spin selector, tactile cue pullback power bar, and keyboard fine-aim support.
- **Multiple Camera Views**: Broadcast, Overhead (2D-style), Cue Aim, and Free Orbit (`Right-drag` to orbit, `Scroll` to zoom).
- **Procedural Web Audio**: Synthesized ball clacks, cue strikes, cushion thuds, pocket drops, and status chimes—zero external audio assets required.

## Controls

| Action | Control |
| :--- | :--- |
| Aim cue | Move mouse or Left-drag on the table (`Shift` for fine aim, `←` / `→` keys) |
| Shoot | Pull down & release the **Power** bar on the right, **or** hold & release `Space` |
| Spin (English) | Click/drag inside the cue-ball spin widget (bottom-left) |
| Place Cue Ball (Ball-in-Hand) | Move mouse over the table and Left-click when the ring is green |
| Orbit camera | Right-drag (or switch to **Orbit** camera preset) |
| Zoom | Mouse wheel |
| Camera presets | `1` Broadcast, `2` Overhead, `3` Cue Aim, `4` Free Orbit |

## Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```
