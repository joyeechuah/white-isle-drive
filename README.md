# White Isle Drive

![White Isle Drive: a red roadster on the coast road in the morning sun, with a dry-stone wall, the sea and the great rock of Es Vedrà behind it](docs/white-isle-drive-es-vedra.jpg)

A free-roam driving game set on a Mediterranean island modelled loosely on Ibiza. Cruise the coast roads, buy and collect cars, set records on speed radars, race AI drivers in time trials and races, find the island's landmarks, take on driving contracts and stop for photos. It runs in any modern browser on desktop or phone, with no install and no build step.

### [▶ Play now](https://joyeechuah.github.io/white-isle-drive/)

**[Controls](#controls) · [Features](#features) · [How it works](#how-it-works) · [Testing](#testing) · [Privacy](#privacy) · [Architecture](docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md)**

![A red hatchback driving along the coastal highway in the late-afternoon sun, with the sea and a rocky islet on the left, and the credits, minimap and speedometer on screen](docs/screenshot.jpg)

## Play

**Online:** play it at [joyeechuah.github.io/white-isle-drive](https://joyeechuah.github.io/white-isle-drive/).

**Locally:** download or clone the repository and open `index.html` in Chrome, Edge, Firefox or Safari. Three.js (`vendor/three.min.js`) and the Barlow fonts (`fonts/`) are bundled with the game, so local play works offline (only optional cloud saves require an internet connection). Browsers block a page opened straight from disk from loading the music files, so opened via `file://` you'll hear the built-in backup music instead; to hear the full soundtrack locally, run `npm start` (or `python -m http.server`) in the folder and open `http://127.0.0.1:4173` (or `http://localhost:8000`).

## Controls

A How to play page opens after PLAY, with these keys on a computer and the touch controls on a phone.

| Action | Keyboard | Touch |
| --- | --- | --- |
| Accelerate / brake and reverse | `W` / `S` or `↑` / `↓` (holding brake stops the car; press it again to reverse) | GAS / BRAKE pads (slide your thumb between them; BRAKE reads REVERSE once a fresh press will back up) |
| Steer | `A` / `D` or `←` / `→` | ◀ / ▶ pads |
| Handbrake | `Space` | HAND BRAKE pad |
| Interact (dealer, events, house) | `E` or `Enter` | Tap the prompt |
| Map and GPS | `M` | MAP |
| Change camera: chase, far, bumper or cockpit (remembered next visit) | `C` | CAM |
| Look behind while driving | Hold `B` | Hold REAR |
| Photo mode | `V` | PHOTO |
| Back on the road | `R` | |
| Pause and settings | `Esc` or `P` | PAUSE |

**Game controller:** left stick steers, right trigger is the gas and left trigger the brake (part-way works too), A is the handbrake, X the prompt (E), Y changes camera, hold the left bumper (LB) to look behind, View/Back opens the map, Start pauses and B goes back. In menus, A confirms and the D-pad moves. The hints on screen name the controller's buttons while you use one, and the keys again once you press one.

Hard impacts transfer speed and damage the vehicles involved, including traffic and race rivals. Damage reduces engine performance, and badly damaged cars smoke. Tap the **DAMAGE** indicator (or choose **VEHICLE CONDITION** from Pause) to see condition and repair choices. **Returning to the garage repairs your car for free**, including via **Go Home** in Pause; returning home ends a current race or contract. When stopped and not racing or test-driving, an optional roadside repair costs **1,000 + 20 × damage percentage** credits (3,000 at 100%) and requires a second confirmation press. A confirmed roadside repair opened from Pause returns to that menu with the condition updated to 0%. Damage warnings appear at 25%, 60%, 90% and 100%. The car stays drivable at full damage. Races start with fresh cars; quitting one gives your car the damage it came with back. Damage lasts for the current drive and is not part of your save.


In the garage, `←` / `→` choose a car and `Enter` drives it; CUSTOMISE opens the options for it (`Esc` or controller B cancels, controller A applies). On the map, drag to pan, scroll or pinch to zoom, click a marker to set the GPS or travel there, or click a road to drop a waypoint.

In photo mode, drag (or use the arrow keys) to move around the car and scroll, pinch or press `+` / `−` to move closer. The LENS and DISTANCE sliders do the same, `1` to `4` pick a look (AS IS, GOLDEN HOUR, NIGHT DRIVE, COASTAL SUNSET), `R` resets the camera, `Enter` takes the picture and `Esc` or `V` goes back to the game. The world stands still while it's open, and the looks change the light only in photo mode. You can also turn the front wheels (WHEELS), tilt the camera (ROLL), show a grid and hide the traffic. LENS reads as a focal length in millimetres.

The pause menu opens photo mode, Instant Replay, the Island Passport, the Contracts board and the Championships board, and sets the time of day, the weather (WEATHER: AUTO, CLEAR, OVERCAST, RAIN or FOG), WET GRIP (COSMETIC by default; REALISTIC makes wet roads slippier in free driving, never in events), COCKPIT FOV, driving assist (keeps the car stable and in its lane), auto gas (off by default, handy on phones), sound effects (SOUND FX), music, graphics quality (AUTO, SHARP or SMOOTH), the time trial ghost, steering sensitivity (STEERING: LOW, NORMAL or HIGH) and, on phones and tablets, TILT STEERING (off by default; level is straight ahead, or lying down the way you hold the phone as you set off, and a tap on the tilt bar sets it again), and which side traffic keeps to (DRIVE ON: LEFT, the default, or RIGHT, as in Spain). The two sound switches are independent. The garage also has its own MUSIC button.

**To drift**, with driving assist on or off: steer, hold the handbrake for about half a second, then get back on the gas and keep steering. Steer the other way to straighten up.

## Features

- A compact island with the old town of Eivissa, Sant Antoni, hill villages, villas, a coastal highway, offshore islets and passing boats, all generated in code at load time
- A day and night cycle in which the sky, clouds and sea change with the hour, and moonlit nights lit by street lamps and your headlights
- Weather that changes as you drive, or stays as you set it: clear, overcast, rain with wet roads, and fog
- Instant Replay of up to the last 45 seconds of driving, from the pause menu or the results screen: helicopter, low wheel, hood and free cameras, from quarter to double speed, with a jump into photo mode
- A cockpit camera with a dashboard, working gauges and a steering wheel that turns with the car
- 24 cars from hatchbacks to hypercars across classes A1 to A7, with paint colours, a 12-car garage and a dealership where you can buy, sell and take a 90-second test drive
- Car models built in code from six body types (supercar, GT, hatchback, muscle car, roadster, SUV): smooth curved bodies with wheel arches, clear-coat paint that reflects the sky, panel lines, grilles and intakes, LED lights, multi-spoke rims with brake calipers. Traffic uses a hatchback and a saloon body
- Customise any car you own from the garage (CUSTOMISE): paint finish (metallic, gloss, matte, pearl), a contrast roof, six rim styles in eight colours, brake caliper colours, spoilers, exhaust tips, their finish and a sport exhaust sound, liveries (twin stripes, side stripe or a race number) in six colours, window tint and your own number plate. You see each option on the car as you pick it; the total is paid on APPLY, and paint colour stays free
- 6 events (time trials and races against AI drivers) with medals and personal bests; traffic on the route only drives your way, so you can overtake
- Race difficulty (EASY, NORMAL or HARD) on the race screen: how fast the rivals drive, and rewards of ×0.75, ×1 or ×1.3. Rivals keep their distance, pass slower cars when the other lane is clear and hold back when it isn't
- Class championships: seven cups, A1 to A7, of three events each, entered in a car of the cup's class. Rounds score 10, 6, 4 or 3 points; 22 of 30 wins the cup and a one-time prize from 25,000 CR (A1) to 180,000 CR (A7). Cup time trials have medal times for the class, and cup races put you against cars of the class
- Time trial ghost: your record run comes back as a see-through car on your next attempt, with the live gap to it in the race panel (GHOST CAR in the pause menu turns it off)
- Photo mode: a free camera around your car, a lens and a roll control, front wheels you can pose, three looks (Golden Hour, Night Drive, Coastal Sunset) and a PNG of the scene without the game's on-screen display
- An Island Passport of 18 landmarks to find by driving to them, from the highest road to the far capes and the villages, each paying credits once, with a bonus for finding them all
- Contracts: parcel deliveries, timed courier runs and scenic tours between the towns, with the GPS guiding you and a reward on completion
- Speed radars, plus a free-ride points streak for speed, near misses, oncoming-lane driving and drifts, paid as credits 3 to 4 seconds after the last one or when you go and do something else; a crash, or being put back on the road, loses them
- Traffic on the roads, keeping to the left by default or to the right (DRIVE ON in the pause menu), a GPS minimap that draws the route to any marker or waypoint, and a full map with fast travel
- Collision damage with impact-based momentum transfer, engine-power penalties and smoke; rear-view control on keyboard, touch and gamepad; **free garage repairs or optional credit-paid roadside repairs** via an interactive condition panel
- Improved driving session lifecycle & reliability: finished AI rivals coast to a stop, inactive tabs stop simulation/audio, traffic vehicles recover from failed placements, NPC collision speeds are clamped, and Firestore rules & expired session handling are hardened for optional cloud saves
- Garage touch controls that support pinch-zoom from the lower information panel, plus stable three-finger pinch handoffs; controller actions don't accidentally activate a second screen
- Five recorded tracks cover the title reveal, garage and customization, daytime cruising, late-night driving and races. Music plays more quietly behind driving menus.
- Engine, tyre, surface and impact sound synthesised live with the Web Audio API
- Responsive HUD for desktop and touch screens in landscape or portrait. On a phone, PLAY turns the game sideways and fills the screen (Android; an iPhone is turned by hand). It remembers a player who chooses to stay upright, and the LANDSCAPE button turns it again
- Optional cloud save: play as a guest, or choose SAVE MY PROGRESS to sign in with Google and back up your credits, cars, customisations and achievements, then carry on from another device. A copy always stays in the browser for offline play, the game shows when it last backed up, and if this device and your account have different progress it asks which to keep (see [CLOUD_SETUP.md](CLOUD_SETUP.md))

## Featured

- **[MakaKami](https://makakami.com.my/app/white-isle-drive)**: one of five Malaysian-made products in its random daily selection, 31 December 2026
- **[Game AI Buatan Malaysia, Ep. 02](https://www.threads.com/share/GmK7GSrge)** by @harmoneerplays: an AI-played video review of the time trials, replay and photo mode, December 2026
- **Playground Arcade**: listed in its guides to [39 free browser games like GTA](https://playgroundarcade.com/news/5-free-browser-games-like-grand-theft-auto/) and [19 for mobile browsers](https://playgroundarcade.com/news/games-like-gta-for-mobile-browser/), for free-roam island driving, December 2026

## How it works

The playable game lives in `index.html`: HTML and CSS for the interface, vanilla JavaScript for simulation and game state, and [three.js](https://threejs.org/) r128 (MIT licence) for WebGL graphics. Terrain, roads, buildings, vegetation, vehicle models, many textures and sound effects are generated in code. Five soundtrack files in `audio/` load on demand. A slow initial load falls back to synthesized music after four seconds if no recording is playing. An HTTP download has two minutes to finish, including its response body. Failed HTTP downloads and decodes retry after 3, 9, 27 and then 30 seconds while the track is needed or preloading. A Content Security Policy restricts network connections and embedded resources.

Optional cloud backup uses Firebase Authentication and Firestore, with the Firebase scripts loaded only when cloud save is used. Hosting is static through GitHub Pages. Node.js, Playwright and ESLint are **development and test tools**, not runtime requirements.

| Component | Technology / entry point |
| --- | --- |
| 3D world and cars | Bundled three.js r128 (`vendor/three.min.js`) / WebGL — `index.html` |
| Driving, races, traffic, controls | Vanilla JavaScript — `index.html` |
| Screens, typography and responsive HUD | HTML / CSS, bundled Barlow fonts (`fonts/`) — `index.html` |
| Audio and soundtrack | Web Audio API, `audio/` |
| Local progress | Browser `localStorage` |
| Optional account backup | Google sign-in, Firebase / Firestore — `CLOUD_SETUP.md` |
| Automated validation | Playwright, ESLint, GitHub Actions — `tests/`, `.github/workflows/test.yml` |

For implementation details, game-state transitions, save handling and test architecture, see **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**. For significant changes, see **[CHANGELOG.md](CHANGELOG.md)**.

## Testing

The game has an automated test suite that plays it in a real browser (Chromium, through [Playwright](https://playwright.dev/)). Node.js and the packages in `package.json` are only needed to run the tests; the game itself still needs no build or install.

```
npm ci                                  # once: installs Playwright, ESLint and the test copy of three.js
npx playwright install --with-deps chromium   # once: the browser Playwright drives
npm test                                # runs every test (serves this folder on http://127.0.0.1:4173)
npx playwright test tests/contracts.spec.js   # one file
npx playwright test -g "photo"          # tests whose name matches
npm run test:report                     # opens the HTML report of the last run
npm run lint                            # ESLint and TypeScript's type check on the game's script
npm run test:node                       # the Node regression suite, no browser (CI runs it on shard 1)
```

`npm start` serves the folder on the same address for playing locally with the full soundtrack.

The tests run against the real `index.html`, read fresh on every run. For tests that need to look inside the game, `tests/support/instrument.js` adds read-only hooks to an in-memory copy; the file on disk is never changed. Both `vendor/three.min.js` (verified against its SRI hash) and `fonts/` are served directly from the repository, so test runs don't depend on outside sites. They cover:

- **Smoke**: the untouched page loads, START, the garage, driving, pause and home; site files and the 404 page.
- **Driving**: throttle, brakes (same at any frame rate), the brake holding the car after a stop and a fresh press reversing, pulling away after braking, gentle corner-assist slowing, steering, handbrake, slides with and without it, the sea reset, R to reset, map travel, keys held while menus are open.
- **Garage and dealership**: buying (charged once), not enough credits, the 12-car limit, selling, test drives, paint.
- **Races and time trials**: rewards paid once, checkpoints in order, the finish line, quitting and restarting, no oncoming traffic on any event route, rivals never driving through each other or through traffic, difficulty (pace, rewards, remembered), and the car braking to a stop past the line before the result.
- **Free-ride streak**: paid once, 4 seconds after a near miss (3.2 after the others) or on leaving free driving (map travel, the dealership, a race, a contract, going home); a crash, or being put back on the road, loses it and says so.
- **Map and GPS**: waypoints and routes, mouse and touch zoom and pan, turning a phone, travelling from a marker.
- **Photo Mode**: where it opens, the world standing still, camera and looks, a real PNG capture, everything restored.
- **Island Passport** and **Contracts**: every landmark and all 9 contracts, each paid once, failures and cancellations.
- **Saves**: reloads, a save from the first release, corrupt and malformed saves, storage being refused.
- **Cloud save** (with a stand-in for Google and Firestore): guests see nothing in the way and download nothing; the first sign-in backs up the guest's progress; another device gets it back; when both differ the player chooses, both ways, and credits are never added together; backups after changes, offline and catching up; another device's newer save isn't overwritten, and the choice waits for the pause menu; a damaged local save never replaces the account's; signing out; the start screen.
- **How to play**: opens after PLAY, shows the keys or the touch controls, fits a laptop and phones both ways up, and a held Enter doesn't skip it.
- **Phones**: touch controls, and layouts at six screen sizes (including 360 px tall phones held sideways), and turning the device, the race panel kept clear of the car and the road, the BRAKE / REVERSE label, rolling a thumb from BRAKE onto GAS, and no zooming from a double tap or a pinch.
- **Traffic and collisions**: cars keep their distance at junctions, in queues and where they appear; failed spawns retry; NPC and player contacts transfer momentum and cause damage, smoke and acceleration penalties.
- **Input handoffs**: one controller press doesn't open a dealership and start a test drive simultaneously; garage pinch gestures retain their position when additional fingers join or leave, including when a finger begins over the info bar.
- **Race and tab lifecycle**: finished rivals decelerate without further race acceleration; an inactive tab skips frames, audio and delayed fade callbacks.
- **Damage, repairs and cameras**: gentle contacts are harmless; harder impacts damage vehicles, lower engine output and show smoke; rear view works on keyboard, touch and gamepad. Repair tests check garage repairs without credit deductions, roadside payments after confirmation, moving/race restrictions and insufficient funds (`tests/damage-repairs.spec.js`).
- **Ghost**: a record run is saved and a slower one isn't, the replay follows the recorded path, is see-through, shows the gap and can't be hit, the switch, and damaged ghosts in a save.
- **Championships**: which cups are open in which car, points, NEXT ROUND, the prize paid once, 22 points to win, quitting a round, class medal times (with the autopilot getting a medal in an A1 and an A7 car), the garage's cups won, and damaged saves.
- **Driving side**: traffic and the car on the left by default, switching to the right at once and after a reload, the mirrored race grid, and ONCOMING points on each side.
- **Controls**: steering sensitivity, steering at 200 to 340 km/h (`tests/high-speed-steering.spec.js`: how far a held key moves the car, the tightest circle, a short tap, and that nothing changes below 140 km/h or in a slide), a simulated game controller (triggers part-way and fully, stick, buttons, and the hints that name them) the on-screen buttons (`tests/touch-controls.spec.js`: how far taps of 0.1 to 0.3 s turn the car at 50 to 160 km/h, sliding GAS, HAND BRAKE, GAS, and where the buttons are on seven screen sizes) and simulated tilt steering on a phone (`tests/tilt.spec.js`: poses, centre, sensitivity and how fast the car follows; `tests/tilt-lying.spec.js`: the same lying on your side; `?tiltDebug=1` shows the numbers on a real one).
- **Camera**: the chase camera keeps the road ahead in view for small, large and low cars; the chosen camera is remembered.
- **Rendering**: real WebGL drawing by day and night and at each graphics setting.
- **Customise**: options show on the car as you pick them and on the car you drive, APPLY pays the total once and saves it, CANCEL and Escape change nothing, options you can't afford can't be applied, every option builds on every body type, a race number reads the right way on both doors, a damaged customisation save is cleaned and selling a car forgets its customisation.
- **Car models**: every car builds a sound body and glasshouse, paint reaches both, cars of one body type share shapes and textures, and freeing a car keeps what the others share.
- **Stability and performance**: no leftovers after many screen changes, long frame gaps, a hidden tab, graphics lost and restored, memory over a long drive, and measurements of frame cost, GPU load, load time and memory.
- **Line endings**: the test hooks fit `index.html` with LF or CRLF line endings, and `.gitattributes` checks text out with LF on every system, Windows included, while binary assets come back byte for byte and `vendor/three.min.js` still matches its integrity hash.
- **Browser audit regressions**: verified fixes for gameplay, graphics, HUD and input defects (`tests/audit-2026-regressions.spec.js`).

GitHub Actions (`.github/workflows/test.yml`) runs ESLint and then the suite on every push to `main` and every pull request, split over six machines at once (`tests/support/ci-shards.js` balances them by the running times in `tests/support/ci-file-seconds.json`; `tests/support/ci-weights.js` refreshes those from a passing run's logs). A failing test fails the run, and each machine's HTML report, with screenshots and traces of any failure, is attached to it.

The tests come in two Playwright projects. `chromium` runs the logic and interaction tests with 3D drawing switched off, which is many times faster. `webgl` runs the tests tagged `@webgl`, which draw with real WebGL. Run one with `npx playwright test --project=webgl`.

Limits: on machines without a GPU, CI runners included, Chrome draws with its software renderer (SwiftShader). The rendering tests prove the scene builds and draws, and the performance numbers are comparisons between runs, not frame rates on real devices. Phones are emulated screen sizes with emulated touch in desktop Chromium. Firefox and Safari aren't covered by the automated tests yet. **Known limitations:** WebGL is required; low-power phones may need the SMOOTH graphics setting; browser storage can be cleared; optional cloud features need Google sign-in and connectivity. The game does not support offline PWA installation or cross-device synchronization for guest saves.

## Privacy

The game has no ads and does not use individually targeted advertising or player-behaviour profiles. It does use **aggregate Cloudflare Web Analytics** for visits, as explained below. Progress is saved in your browser's `localStorage` (key `white-isle-drive-v1`); clearing site data resets it. Game progress is not uploaded to Firebase unless you opt into cloud saving.

Visits are counted with [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/): page views, the country, the browser and device type, the page the visit came from, and how fast the page loaded. It uses no cookies or browser storage and doesn't identify anyone. It only runs on the game's own site, and not at all if your browser sends Global Privacy Control or Do Not Track.

Accounts are optional. If you choose SAVE MY PROGRESS and sign in with Google, the game stores your save, a short summary of it (credits, number of cars, level, landmarks, cups) and the time of each backup in a Firebase (Google) database under your Google user id. Only you can read or write it. Your name and email come from Google for showing who is signed in; they aren't stored in the save, and this browser keeps them only while you're signed in. SIGN OUT stops the backups and clears them. Your progress stays in the browser with your account's id, but no name or email, so if a different Google account signs in on this browser, the game asks before your progress goes to it. The feedback links only open Google Forms or GitHub in a new tab when you click them; the form collects no email addresses.

**External connections:** three.js r128 (`vendor/`, MIT) and the Barlow fonts (`fonts/`, SIL OFL 1.1) come with the game, as does the soundtrack, served from this site's own `audio/` folder. On the official site, eligible visits load Cloudflare's analytics script and send aggregate analytics; requests are suppressed when Global Privacy Control or Do Not Track is detected. Google sign-in and Firestore require additional Google/Firebase requests **only if cloud saves are used**; the Firebase client scripts are downloaded on first use. The Content Security Policy in `index.html` lists the network origins permitted for those capabilities. An origin being permitted does not mean it is contacted on every visit.

The fonts are served from this site's own `fonts/` folder, so no font request reaches Google. To use system fonts instead in a self-hosted copy, remove the `fonts/fonts.css` link in the `<head>` of `index.html`.

## Music

Jo Yee generated the soundtrack with Google Flow Music under a Google AI Plus plan. It features *White Isle Drive (Title Cue)* on entry, *Showroom Finish* in the garage and dealership, *Coastal Drive Loop* during daytime free driving, *Island Night Drive* after dark and *Coastal Checkpoint Run* during races and time trials. The backup tracks used when the files can't load are composed in the game's code.

## Project development and contributions

This project was created through AI-assisted development. My contributions include defining features and UX requirements, selecting trade-offs, reproducing and documenting bugs, validating game behaviour through playtesting, and reviewing automated checks and pull requests. The implementation has evolved through iterative fixes to driving physics, mobile controls, performance, collision systems and lifecycle behaviour. The [changelog](CHANGELOG.md) records major developments; the [architecture guide](docs/ARCHITECTURE.md) explains how to navigate the code.

## Feedback

Found a bug or have an idea? I'd love to hear it.

- **[Quick feedback form](https://forms.gle/bPk18BbmhaGLNJtD9)** takes about a minute and needs no account. It's also what **SEND FEEDBACK** in the in-game pause menu opens.
- **[GitHub issues](https://github.com/joyeechuah/white-isle-drive/issues/new/choose)**: if you have a GitHub account, the bug report and idea forms there let you follow the fix.

## How this was made

This game uses AI-assisted coding. I directed features and design, tested gameplay, reported issues and reviewed proposed fixes; implementation was developed with AI coding assistance, including Claude, Codex and Gemini. Verification combines Playwright browser tests and hands-on playtesting. Contributions and implementation details are outlined above and in the linked documentation.

## Copyright

Copyright © 2026 joyeechuah. All rights reserved. You are welcome to link to the [live game](https://joyeechuah.github.io/white-isle-drive/) or embed it on your page with credit. Please ask before hosting a copy or reusing the code, artwork or music. The [full notice](LICENSE) has the details; three.js and the Barlow fonts keep their own licences.

## Disclaimer

This is an unofficial, non-commercial fan project. It is not affiliated with, endorsed by or sponsored by any game publisher or car manufacturer. Car makes and model names are trademarks of their respective owners and are used only to identify the vehicles; the car models are simplified original shapes with no logos. The island is a stylised interpretation and not an accurate map of Ibiza.
