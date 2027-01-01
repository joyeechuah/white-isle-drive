# Changelog

Notable development milestones for [White Isle Drive](README.md). This is a curated record of changes, not a complete release history; the project does not yet use tagged semantic versions. Entries describe changes that are **merged into `main`** unless marked otherwise.

## Unreleased: first-visit and phone fixes

- **Cloud save:** a damaged save on this device, or credits earned while a backup is on its way, can no longer cost you progress: the game reads your account before sending anything to it, and asks which progress to keep when both have changed.
- **One-time prizes:** a cup or the full Island Passport is stored together with its prize, so a full browser storage can't leave it marked as paid without the credits.
- **If the picture stops:** when a phone or graphics driver takes the graphics away, the game pauses, says so and carries on when they return. If that happens as the game starts, it says to reload instead of showing "Loading" for ever.
- **Phones:** no part of the display covers another any more, held upright or sideways, full screen or with the browser's address bar showing. Messages come up under a contract, race or streak panel, and the test-drive countdown is no longer hidden behind MAP. The repair screen shows all its buttons on a phone held sideways. Small windows on a computer had the same overlaps.
- **Landscape:** on a phone held upright, PLAY turns the game sideways in full screen by itself. STAY UPRIGHT or LEAVE FULL SCREEN keeps it upright from then on, and a LANDSCAPE button on the screen turns it again. Switching on tilt steering while upright offers it at once.
- **Tilt steering** is measured afresh. Level is straight ahead, instead of wherever the phone was at the last RESUME or while it was still being turned. The same movement steers the same whether the phone stands up or leans back, held upright or sideways, and the car follows the hand twice as fast at speed. A bar shows where the wheel is, and a tap on it makes the way you hold the phone straight ahead. TILT SENSITIVITY in the pause menu is LOW, NORMAL or HIGH: all of the steering is at 55, 45 or 35 degrees, with finer steps near the middle. After a steering button the tilt waits until the phone is about level, or 0.8 s, and comes back gently, instead of undoing what the button did. If the sensor goes silent the tilt stops steering, and a RECENTRE ends with a pause or when tilt is switched off.
- **Tilt steering lying down:** on your side the phone is 45 to 90 degrees from level, which was full lock all the time, and RECENTRE refused. Now the way you hold it as you set off is straight ahead, a moment after you hold it still. RECENTRE takes any position, and in full screen the picture no longer turns over while you steer. Sitting up, level is still straight ahead.
- **Phone steering buttons:** a tap turns the car a little at once instead of almost nothing until you let go, and the same press turns it about the same at any speed from 80 km/h up: 3 degrees for 0.2 s. Held, it builds up evenly to all of the steering, instead of taking nearly half of it at once, so a slightly long press no longer throws the car across the road. STEERING (SLOW, NORMAL, FAST) changes all of this, and now also counts with the handbrake on. Between the two buttons is a neutral space, so a thumb can rest there without lifting. Keys and controllers steer as before.
- **Phone pedals:** HAND BRAKE is bigger and has moved from the middle of the screen to beside GAS, a little above it, with BRAKE over GAS. A thumb slides GAS, HAND BRAKE, GAS without lifting, and the car is no longer hidden behind the button.
- **AUTO GAS and reversing:** braked to a stop, the car waits 0.7 s before AUTO GAS sets off again, so a second press of BRAKE reverses. GAS starts it at once.
- **After a pause:** a steering or brake press right after RESUME starts afresh instead of carrying on from the one before.
- **Drift points:** a car knocked sideways by a wall or another car scores nothing for it. A crash used to end the streak and start the next one with DRIFT.
- **Cockpit view:** it opens at 80° instead of 66°, so you see more of the road without looking for COCKPIT FOV in the pause menu. A saved 66° moves over once; any other angle stays as it was.
- **BRAKE warning:** with driving assist off, the BRAKE button lights up and a sign says BRAKE when you are too fast for the bend or the end of the road ahead, and goes out when you are slow enough. It never touches the car. With assist on nothing changes.
- **Steering at very high speed:** holding left or right works at top speed again. At 300 km/h a held key moved the car 12 cm to the side in the first half second, STEERING HIGH hardly more, and the tightest circle was 418 m. From 140 km/h up the key now turns the wheel in faster, and the air presses the car down, so there is more grip the faster you go: 52 cm and 293 m at 300 km/h. A short tap is still a small correction. Nothing changes below 140 km/h, in a slide, or in the speeds driving assist picks. The BRAKE warning counts with the new grip.
- **Sea and blur on slower computers:** on a computer at the edge of its speed, GRAPHICS: AUTO switched the reflection in the sea and the motion blur on and off every half minute, so the water kept changing colour. Once the picture has had to get simpler, both now stay off until you change GRAPHICS or the window's size.
- **BRAKE warning in the rain:** with WET GRIP: REALISTIC the sign now counts with the wet road. It came too late, as on a dry one.
- **Rain you can see:** RAIN now has falling drops, which stream towards you as you speed up, stay out of the cabin and hold still in a photo.
- **Driving on the left:** stop lines and speed limit signs are on the side in use, and change over with DRIVE ON.
- **Tyre marks and smoke:** a slide leaves two dark marks on the road that fade after a few seconds, with smoke off the rear tyres. Driving off the road raises dust, and a wet road throws up spray. A device set to reduce motion shows only the marks.
- **The island:** the dealership's forecourt no longer swallows the wheels; hillside villas stand on low foundations across the whole island, have solid side wings and no trees growing through them; each bush slows the car once.
- **Driving assist:** the car slows evenly for the end of a road. A short steering press near a junction no longer makes it brake hard, and turning in never brakes harder than the pedal does.
- **Drifting:** the handbrake takes the car round a bend. The steering sets how far it slides, up to about 35°, and the car's path bends from the start; it used to run on to the outside of the bend and then come round faster and faster, four times as far at 60 km/h as at 200. Now a second of handbrake turns it about the same at any speed and slows it for the bend. Let go, it goes where it points; on the gas and still steering, the slide carries on for a moment. Steering the other way catches it. With a controller's stick or tilt, a little more steering turns a sliding car only a little more.
- **Controller:** the D-pad and A work the pause menu and the screens opened from it.
- **Pedals and steering buttons:** a finger between two on-screen buttons no longer flickers from one to the other. Letting go of the gas stops the engine's pull at once, gas and brake together hold a standing car instead of reversing it, a car put back on the road stays put, and with AUTO GAS on the handbrake holds a standing car. The brake slows a car sliding sideways instead of putting it in reverse, a quick second press reverses a standing car, and leaving the garage always starts clean. With AUTO GAS on the handbrake slows a moving car too, where it used to speed up. A finger held on BRAKE to a stop doesn't reverse after another touches GAS, and a car standing on a hill stays there.
- **Driving assist, switched back on:** it holds the lane the car is in. It used to steer back to the lane it had held before, across the road.
- **Repairs:** a car swapped at the dealership keeps its damage until you go home, so swapping there and back no longer repairs it for free. Quitting a race gives the car its damage back too.
- **Free-ride streak:** travelling from the map, opening the dealership, starting a race or going home pays the points you have built up, as starting a contract already did. The first three threw them away. Being put back on the road still loses them, and now says so.
- **Speed in a slide:** the speedometer, speed radars, contract stops, prompts and the free-ride streak go by how fast the car is really moving. They took only the part along its nose, so a car sliding sideways at 100 km/h read as little as 0. A radar counts you once, a courier's time runs out on the same second at every frame rate, and the GPS never shows less than the distance still to go.
- **Instant replay:** every control fits on very small screens, and the clock no longer shows an extra digit just before ten seconds.
- **Championships:** opening a finished cup with AGAIN and cancelling, or quitting its first round, keeps the last score.
- **Traffic:** a car coming up behind you on the highway stops in time when you stand still, and drives round you by the lane going its way, once that lane is free, instead of the oncoming one. Changing DRIVE ON, a reset, leaving the dealership and a race start never put another car on top of yours.
- **Race starts:** the car stands still until GO on a sloping grid, and with AUTO GAS on it sets off at GO after a reset too.
- **Map and sign-in:** the map opens with the whole island on screen and no marker over a place name, and after closing Google's sign-in window you can try again at once.
- **Safari:** pressing APPLY straight after typing a number plate works the first time.
- **Camera:** the chase view comes back out from a wall at the same speed on every phone and screen, and the shake of a crash dies away while you look behind instead of coming when you let go of REAR. Among trees, where the camera comes in close, the car stays in the picture; it used to drop below the bottom edge.
- **Selling a car** pays its credits without driver XP: one sale could take a new driver to level 5.
- **Easier to read:** the start screen's messages and the replay's title have a dark backing, and on an upright phone the dealership shows the whole car, clear of its name.
- **Also:** a map popup stays with its marker when the phone is turned or the map is zoomed; the map's key no longer covers the scale on a phone held sideways; replayed traffic no longer floats; no grass shows through the road at junctions on a phone; the pause menu needs no scrolling in a laptop's browser window; leaving the window while the garage door opens pauses the game.

## 2026-12: weather, replay and cockpits

- **Cockpit camera ([#63](https://github.com/joyeechuah/white-isle-drive/pull/63), [#64](https://github.com/joyeechuah/white-isle-drive/pull/64), [#82](https://github.com/joyeechuah/white-isle-drive/pull/82)):** dashboards by class, live gauges, head motion and a choice of field of view.
- **Photo mode ([#67](https://github.com/joyeechuah/white-isle-drive/pull/67)):** wheel pose, roll, focal length, grid and traffic.
- **Weather ([#69](https://github.com/joyeechuah/white-isle-drive/pull/69)):** clear, overcast, rain and coastal fog, with optional wet grip.
- **Instant replay ([#74](https://github.com/joyeechuah/white-isle-drive/pull/74)):** the last 45 seconds, with four speeds, cameras and photo mode.
- **Performance panel ([#71](https://github.com/joyeechuah/white-isle-drive/pull/71)):** `?perf` shows frame times.
- **Corner assist ([#79](https://github.com/joyeechuah/white-isle-drive/pull/79)):** no more hard braking before bends and town junctions.
- **Faster loading ([#84](https://github.com/joyeechuah/white-isle-drive/pull/84)):** the graphics are prepared side by side, and the loading bar keeps moving meanwhile.
- **How to play ([#85](https://github.com/joyeechuah/white-isle-drive/pull/85)):** a page of controls and tips after PLAY, before the garage.
- **Race rivals ([#86](https://github.com/joyeechuah/white-isle-drive/pull/86)):** rivals no longer freeze behind traffic at a junction.
- **Start screen credit ([#83](https://github.com/joyeechuah/white-isle-drive/pull/83)).**

## 2026-11-10 — Driving, controls and session stability

- **Collision damage and rear view ([#33](https://github.com/joyeechuah/white-isle-drive/pull/33)):** impacts transfer speed, damage player and AI vehicles, reduce driving performance and produce smoke; look behind with keyboard `B`, touch REAR or controller LB. Returning to the garage repairs damage for free.
- **Mobile garage pinch ([#37](https://github.com/joyeechuah/white-isle-drive/pull/37)):** two-finger zoom works when a finger lands over the lower garage information panel.
- **Controller and touch handoffs ([#35](https://github.com/joyeechuah/white-isle-drive/pull/35)):** a single controller action no longer both opens the dealership and initiates a test drive; the garage tracks pinch pointer pairs to avoid sudden zoom jumps when fingers join or leave.
- **Race, traffic and inactive-tab lifecycle ([#36](https://github.com/joyeechuah/white-isle-drive/pull/36)):** finished rivals decelerate without renewed racing acceleration, failed traffic placement can recover, and inactive tabs stop running simulation/audio or delayed fade work.
- **Vehicle repair screen ([#38](https://github.com/joyeechuah/white-isle-drive/pull/38)):** tapping the damage HUD or choosing vehicle condition in Pause displays damage severity, engine power loss and repair choices. Garage repairs remain free; optional stationary roadside repairs cost 1,000 CR + 20 CR per percentage point of damage and require spending confirmation. Repairs are blocked in races and test drives. Added warnings at 25%, 60%, 90% and 100% damage.
- Expanded Playwright regression coverage for collisions, camera input, garage gestures, controller screen transitions, finished rivals, tab ownership and repair payment and restrictions.

## Existing gameplay systems

The game includes an open-world Mediterranean island, procedural scenery and vehicle models, a dealership and garage customisation, day/night driving, timed events and AI races, class championships, a time-trial ghost, speed radars, a landmark passport, driving contracts, a map with GPS and travel, photo mode, Web Audio soundtrack/sound effects, guest saves and optional Google/Firebase cloud backup.

## Maintaining this file

- Record *merged*, user-visible features and significant bug fixes.
- Cite a pull request when available; do not describe draft or open pull requests as released.
- Update the README's controls and feature instructions when behaviour changes.
- After introducing release tags, replace date-only headings with version headings and retain links to the corresponding tags.
