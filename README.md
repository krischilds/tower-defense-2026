# Neon Bastion

Neon Bastion is a browser-based sci-fi tower defense game built with Vue, TypeScript, and Three.js. Gameplay uses WebGPU when available and falls back to WebGL 2.

## Getting started

Install dependencies and start the development server:

```sh
npm install
npm run dev
```

Open the local URL printed by Vite in a browser with WebGPU or WebGL 2 support.

## .NET web host

The .NET 10 host serves the production Vite build. Install Node.js 22 and the
.NET 10 SDK, then run these commands from the repository root:

```sh
npm ci
npm run build -- --base=./
dotnet run --project WebHost
```

Open the URL printed by ASP.NET Core. Rebuild the frontend before rebuilding
or publishing the host after frontend changes.

To publish a framework-dependent deployment:

```sh
npm run build -- --base=./
dotnet publish WebHost --configuration Release --output host-publish
```

Copy the contents of `host-publish` to the server and run `dotnet WebHost.dll`
with the .NET 10 ASP.NET Core runtime installed. Configure the listening address
with `ASPNETCORE_URLS` as appropriate for the server. In production, serve the
app over HTTPS (for example, through a reverse proxy); WebGPU requires a secure
context. The GitHub Actions workflow also produces a `dotnet-web-host` artifact,
and deploys it to the Lightsail server on pushes to `master`. Configure the
deployment directory and IIS application pool as described in the
[workflow documentation](.github/workflows/README.md#deploy-to-lightsail).

## How to play

Choose an unlocked level from the level list. There are five distinct levels; completing one unlocks the next and marks it with a checkmark. Completion is saved in this browser, not shared across browsers or devices. If saving fails, the game warns you and retains progress only for the current session.

Each level starts fresh and paused so you can place towers before the first wave. After a level is completed, the game pauses, shows a completion message, and returns to the level list. Choose any unlocked level to play. Use **Return to levels** in the game menu to abandon the current run and choose another unlocked level. Build on available tiles, defend the core from incoming enemies, and use credits from kills and cleared waves to build and upgrade your defenses. Towers cannot be placed if they block every route to the objective. Click a placed tower to inspect it, change its target priority, upgrade it, or sell it.

The game HUD shows the current level number, wave, and enemies remaining alongside your credits and core health.

Select towers from the bottom bar. Use **None** to clear your selection and the adjacent playback controls to reset, start, pause, or change speed. Reset starts the level over paused, retaining your speed and camera settings. Clicking the paused wave countdown also starts or resumes play.

Open the **Menu** tab on the right for tower details, camera controls, and settings. By default the game pauses while the menu is open and resumes on closing only if it was running before; this can be changed in menu settings. Selecting a placed tower opens its details. Outside clicks close the drawer; clicking a tower keeps its details open. You can also close the drawer with the tab.

Use the speed selector to play at 0.1×, ¼×, ½×, 1×, 2×, 4×, or 10× speed.
The wave countdown shows the time remaining before enemies arrive; it pauses with the game and can be skipped with **Send now** or N.

Cannon and missile towers turn toward their targets before firing. Their shots lead moving targets but can miss; missiles from upgraded towers can make one wide turn back toward their original target after a miss. Projectiles explode on blocked tiles, dealing their usual splash damage at the impact point.

The Catapult swings its arm as it lobs high-damage bombs up to six tiles toward a target's position when fired. Each bomb explodes on landing or when it strikes a wall, damaging enemies in the impact tile and its eight neighboring tiles. Bombs arc over low walls; taller walls can block them, depending on the arc and where the wall is along the flight path.

Explosive impacts show a fireball and shockwave; WebGPU also adds smoke and sparks.

Each tower has one two-step upgrade chain:

- **Cannon — Siege:** improves splash and range, then increases splash and damage.
- **Laser — Lance:** improves range and armor penetration, then extends range and fully penetrates armor.
- **Tesla — Storm:** increases chain coverage, then adds more jumps and reduces damage falloff.
- **Missile — Warhead:** increases damage and range and adds a one-time return maneuver, then adds damage and armor penetration.
- **Catapult — Ballistics:** raises the bomb's arc and damage with each upgrade.

The base tower is Level 1. Its first upgrade is Level 2; Level 3 is available only after Level 2 is purchased.

## Controls

| Action | Controls |
| --- | --- |
| Pan camera (WebGPU) | Drag, WASD, or arrow keys |
| Rotate camera (WebGPU) | Right-drag or Q/E |
| Top-down view preset (WebGPU) | Top-down button beside the rotation controls |
| Zoom (WebGPU) | Mouse wheel or pinch |
| Select a tower to build | 1–5 |
| Cancel placement / selection | 0 or Escape |
| Sell selected tower | X or Delete |
| Toggle enemy route display | P |
| Start or pause | Space |
| Send the next wave immediately | N |

With WebGPU, the game starts in the centered, near-overhead Top-down view, and its button is selected. Clicking the preset returns to this view with a smooth transition; the rotation buttons also turn smoothly. Panning, manually rotating, or zooming interrupts these moves. In debug mode, the camera readout in the menu shows the position, target, yaw and pitch (in degrees), distance, field of view, and aspect ratio as you adjust the view.

With WebGL 2, a dismissible notice identifies the reduced fallback mode. The camera is fixed to show the full battlefield. Pan, rotation, and zoom controls are unavailable. To reduce rendering work and keep the field visible at a distance, the game also limits render resolution and omits fog, decorative sparks, and smoke; gameplay indicators remain visible.

## Development

```sh
npm run dev       # Start the development server
npm run dev -- --mode debug  # Start with the camera debug readout
npm test          # Run the test suite
npm run build     # Type-check and create a production build
npm run preview   # Preview the production build
```

The simulation rules are kept separate from rendering and the UI. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for implementation details and planned milestones, including local API and database development.

For CI and host packaging, see the [workflow README](.github/workflows/README.md).
