# HemoNaut

An arcade biological tunnel shooter. You pilot a microcatheter craft up a
patient's internal carotid toward a cerebral aneurysm, clearing pathology,
sparing healthy blood components, and deploying a flow-diverting stent at the
treatment site.

Built to [Specifications.md](Specifications.md).

## Running it

Open `index.html` in a browser. That is the whole procedure — no server, no
install, no build step.

The scripts are plain classic scripts rather than ES modules precisely so the
page works over `file://`; module fetches are blocked there by CORS.

If you prefer to serve it (for example to test on a phone on the same network):

```bash
python3 -m http.server 8123
```

## Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` / arrows | Steer |
| `Q` / `E` | Manual bank |
| `Shift` | Boost with the bloodstream |
| `Ctrl` | Decelerate |
| `Space` / left click | Fire ablation wave |
| `X` | Fire ultrasonic pulse |
| `F` | Deploy the flow diverter at the aneurysm |

On touch devices an on-screen stick and FIRE / PULSE / DEPLOY buttons appear
automatically.

## How it plays

- **All weapons fire straight up.** There is no mouse aiming — steering sets the
  firing lane, and you line targets up above the craft.
- **Do no harm.** Red cells, white cells and platelets are healthy tissue.
  Destroying them costs bioscore, heavily: `-90` for a red cell, `-135` for a
  platelet, `-315` for a white cell — more than an embolus is worth. The
  tactical scan shows `WEAPONS FREE` or `HOLD FIRE` for whatever is under the
  marker, and the results screen reports collateral hits in red with their
  total cost.
- **Hull integrity only ever falls from impacts** — collisions and vessel-wall
  contact. Your own weapons never damage the craft. This deliberately diverges
  from specification 6.1, which also asks for an integrity penalty on
  collateral damage.
- **Counter-steer.** The lumen bends constantly and throws the craft toward the
  outside of every curve.
- **Durability is hit points, not resistance.** A thrombus takes two impacts, an
  embolus and wall plaque three. Every object receives the same knockback and is
  shoved back up-vessel, visibly shrinking, when hit.
- **Threats that slip past you accumulate lumen occlusion.** Let it reach 100%
  and the artery blocks — immediate mission failure.

## Source layout

| File | Responsibility |
| --- | --- |
| `src/config.js` | Every tunable constant; values quoted by the spec are marked |
| `src/utils.js` | Shared math, including the positive-modulo depth wrap |
| `src/vessel.js` | Route curvature, the shared projection, tissue rendering |
| `src/ship.js` | Craft physics, curve inertia, rear-view rendering |
| `src/entities.js` | Bloodstream objects: motion, arcade timing, per-type art |
| `src/director.js` | What spawns, when, and how the catalogue is introduced |
| `src/weapons.js` | Waves and screen-space hit detection; the targeting marker |
| `src/effects.js` | Impacts, debris, hull disintegration, shake and vignette |
| `src/audio.js` | Procedural Web Audio cues — no audio assets |
| `src/hud.js` | DOM HUD and the transient banner stack |
| `src/game.js` | Mission state machine, collisions, scoring, render order |
| `src/main.js` | Canvas sizing, the frame loop, overlay flow |

## Notes

Prototype build. Not a medical simulation, and deliberately not a realistic
model of blood cell density — the craft's implied repulsion field parts most
healthy traffic so the lumen stays readable.
