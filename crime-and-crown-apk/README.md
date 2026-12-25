# 👑 CRIME & CROWN: AFTER DARK — Android Edition

A standalone **GTA-style open-world game for Android**, ported from the Roblox
place [`CRIME_AND_CROWN_AFTER_DARK.rbxl`](../CRIME_AND_CROWN_AFTER_DARK.rbxl).
It is **not** a Roblox game anymore — it is a normal Android app (APK) built
with [Three.js](https://threejs.org) + [Capacitor](https://capacitorjs.com),
with all gameplay systems re-implemented from the original Luau scripts.

## What's in the game

Your Roblox systems, ported 1:1 in spirit:

| Roblox system | Android edition |
| --- | --- |
| `WorldBuilder` / `Config` (Crown Metropolis) | Procedural 3D city district: road grid, towers with lit windows, neon district signs, trees, street lights |
| `WantedSystem` (5-star ladder) | ★ patrol officers on foot → ★★ police cruisers + shooting → ★★★ more cruisers → ★★★★ + police helicopter with searchlight → ★★★★★ heavy pursuit. Heat decays when hidden, at the Safehouse, or after a Pay'n Spray respray |
| `VehicleSystem` / `Catalogs` | Driveable cars incl. the **Timberline Rally Car**, **Crotch Rocket 1000**, **Street Bike**, **Redrock Cruiser**, **Redrock Cargo Truck**, Crown Cabs — steal parked cars, traffic drives the city |
| `CombatSystem` | Punch (👊), Carbine Rifle shooting (🔫) with tracers, muzzle flash, destructible crates & explosive barrels |
| `NPCSystem` | Pedestrians who walk the sidewalks and flee from danger / speeding cars |
| `DayNightSystem` | Full day/night cycle — the city lights up with neon after dark |
| `WeatherSystem` | Clear / fog / rain cycle (also toggleable from the phone) |
| `StorySystem` — "Ashes of Crown City" | 6 story missions: First Wheels → Hot Delivery → Robbery Run → Five-Star Run → Crown Street Race → Safehouse, then free-roam hustling |
| `HUD`, `Minimap`, `Phone`, `AlertController`, `PlayerData` | GTA-style HUD (cash, clock, wanted stars, health/armor), rotating circular minimap, phone menu (weather, outfit change to shed heat, save reset), toast alerts, progress saved on-device |

**Crimes & economy:** rob the **24H MART** and the **GUN STORE** (stand in the
ring, tap ROB), smash crates, steal cars. Everything raises your wanted
stars — spend cash at the **Pay'n Spray** to respray and cool off, or hide at
the **Safehouse**. Get arrested (BUSTED) or wasted and you wake up at the
station/hospital minus your fines.

## Controls

**Touch (Android):** left virtual joystick to move/steer · drag right side to
look · 👊 punch / 🔫 shoot · ⬆ jump · RUN sprint toggle · USE/ENTER/EXIT/ROB
context button · GAS/BRAKE pedals while driving.

**Desktop:** `WASD` move · `Shift` run · `Space` jump · `E` enter car/interact ·
`F` shoot · `Q` punch · mouse-drag to look · wheel zoom · `P` phone · `M` mute ·
`Esc` pause.

## Play in a browser (no install)

```bash
cd crime-and-crown-apk
npm install
npm run dev        # then open http://localhost:5173
npm run build      # production build into dist/
```

## Build the APK

### Option A — GitHub Actions (already wired up)

The workflow [`.github/workflows/build-apk.yml`](../.github/workflows/build-apk.yml)
builds a debug APK on GitHub's Android runners and uploads it as a workflow
artifact (`crime-and-crown-after-dark-apk`). Trigger it from the repo's
**Actions** tab → *Build Android APK* → *Run workflow*, or push to the branch.

### Option B — locally with Android Studio / SDK

Requires Node 20+, JDK 17 and the Android SDK:

```bash
cd crime-and-crown-apk
npm install
npm run cap:sync                     # builds web app + syncs into android/
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

Then copy the APK to your phone and install it (enable "install from unknown
sources"). To open the project in Android Studio: `npm run cap:open`.

## Project layout

```
crime-and-crown-apk/
  index.html            # UI shell: HUD, minimap, phone, menus, touch controls
  src/main.js           # the whole game (Three.js): world, vehicles, police AI, missions…
  src/style.css         # GTA-style HUD/menus
  vite.config.js        # dev server + static build (relative paths for WebView)
  capacitor.config.json # appId com.crimecrown.afterdark, webDir dist
  android/              # generated Capacitor Android project (Gradle)
```

## Notes

- The original `.rbxl` files stay in the repo root untouched — this edition is
  a separate, standalone game inspired by/ported from them.
- Fan project. Not affiliated with Roblox Corporation or Rockstar Games.
