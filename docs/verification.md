# Verifying a classroom release

Start with the [local checks](../README.md#run-locally). The browser suite opens a temporary loopback server, uses generated levels and closes the server before its offline checks. It needs no real microphone or teacher data.

## Exercise the supported browsers

After `npm ci`, install the browsers required on the test host. The default `npm run test:browser` builds the application and runs Chromium. To check the same build in all three engines, use the following commands.

```sh
npx playwright install chromium firefox webkit
npm run test:browser
BROWSER=firefox npx tsx scripts/browser-check.ts
BROWSER=webkit npx tsx scripts/browser-check.ts
```

On Linux, install the Playwright system libraries for each engine. Firefox also needs an audio output, which can be a virtual sink. A successful run reports three passes covering the pre-start classroom, the live meter and disconnected operation. Check the process exit status as well. CI runs the Chromium path and tests the container on native amd64 and arm64 runners.

The [browser suite](../scripts/browser-check.ts) checks 16 states with axe-core rules for WCAG 2.0 and 2.1 levels A and AA. It also checks keyboard navigation, focus after interruption, all twelve themes, mute, imports, export contents, a lost bookmark, a disconnected health endpoint and offline credits. Automated rules cannot certify accessibility.

### Check the transition with a screen reader

1. Turn on the screen reader before opening the meter. Tab to Try demo and press Enter.
2. Listen for the demo slider, its initial value of 43 and the microphone-off description. Press End and Home without tabbing away. The value should reach 100 and then 0. The classroom message should change each time.
3. Exit the demo. Start the microphone on a test device, pause the display, resume and stop. Check that the microphone state is clear at both ends of the session. Cancel a pending request and confirm that focus returns to Start microphone.

On Linux with Orca 46.1, the demo initially stayed in browse mode and End skipped the slider in both Chromium and Firefox. Waiting 80 ms before moving focus let both browsers announce the control and enter focus mode. The microphone starts and stops independently of that delay. The Chromium test used generated input and a virtual audio output.

## Where past failures are tested

The short revisions identify earlier changes in this repository. Each row names the behavior to preserve as the implementation changes.

| Earlier change | Behavior | Regression checks |
| --- | --- | --- |
| `445d8c5` | Permission needs a teacher action. Pause retains the live stream. Stop releases it even after a late grant. Calibration needs real samples and can be cancelled. | [Microphone lifecycle](../client/src/hooks/use-microphone.test.tsx), [classroom flows](../scripts/browser-check.ts) |
| `4004efb`, `664da26`, `30685d3` | New readings keep settled positions. Changing themes or screen size keeps artwork in view. Older calm preferences still work. | [Canvas lifecycle](../client/src/components/canvas-visualizer.test.tsx), [particle bounds](../client/src/lib/audio-themes.test.ts), [settings migration](../client/src/lib/voice-meter-settings.test.ts) |
| `ae44465`, `73ee627`, `7793bd8` | A louder room raises the bounce across refresh rates. Smoothing follows elapsed time. A short spike cannot trigger a cue. | [Level calculation](../client/src/lib/audio-level.test.ts), [particle motion](../client/src/lib/audio-themes.test.ts), [feedback timing](../client/src/hooks/use-meter-feedback.test.tsx) |
| `e4f41f7`, `b3b2c92`, `30685d3` | A visual burst alone stays silent. A sustained crossing uses the latest sound and settings. | [Browser interaction](../scripts/browser-check.ts), [feedback](../client/src/hooks/use-meter-feedback.test.tsx) |
| `7ca9c8c`, `41421b4`, `e650cd6` | Cues play after a user gesture, stop cleanly, stay muted at zero and have consistent energy and peak limits. | [Alert samples and playback](../client/src/lib/alert-player.test.ts), [preview races](../client/src/hooks/use-sound-cues.test.tsx) |
| `8be35a9`, `06de217`, `b1e0eaa` | Creator credit, current year, support link and capitalization stay visible. | [Classroom footer](../scripts/browser-check.ts) |
| `ef6ffd2`, `78d20b4`, `3946dd8`, `96223e5` | The canonical site, sitemap, share image, logo and install icons agree. | [Public metadata](../client/src/metadata.test.ts) |
| `8f7482a`, `c0958ad`, `596c49e`, `6555838` | Static files work, health responds on the configured port, the image builds and the process exits cleanly. | [HTTP behavior](../server/app.test.ts), [image smoke test](../scripts/check-image.sh), [CI](../.github/workflows/build-and-deploy.yml) |
| `2d2b2ac` | Keep production dependencies audited, prevent framing and restrict device access. | [Server headers](../server/app.test.ts), [CI](../.github/workflows/build-and-deploy.yml) |

Additional suites cover [saved rooms](../client/src/components/room-profiles.test.tsx), [storage changes](../client/src/hooks/use-local-storage.test.tsx), [bounded transfers](../client/src/lib/settings-transfer.test.ts), [display mode](../client/src/hooks/use-display-mode.test.tsx), [calibration feedback](../client/src/components/status-panel.test.tsx), [worker generation](../server/service-worker-build.test.ts) and [offline installation](../server/service-worker.test.ts).

## Measurements from the classroom upgrade

The comparison starts at `948d7b3`. The right column was measured on the upgraded source before publication. Sizes are uncompressed production files. Package counts and advisories come from npm audit metadata at verification time and can change.

| Measure | Previous | Upgraded |
| --- | ---: | ---: |
| Entry JavaScript, bytes | 434,168 | 205,360 |
| Entry CSS, bytes | 59,922 | 30,029 |
| Production packages including transitive dependencies | 336 | 75 |
| Production advisories reported by npm | 13 | 0 |
| All advisories reported by npm | 28 | 0 |
| Application directory in the amd64 container, KiB from `du -sk /app` | 265,588 | 6,764 |
| Vitest cases | 16 | 227 |

A separate V8 run measured 1,020 of 1,215 lines (84.0%) and 688 of 968 branches (71.1%) in the TypeScript under `client/src` and `server`. This excludes test files and the browser suite. To reproduce in a disposable checkout, install `@vitest/coverage-v8` matching the locked Vitest version, then run the following command.

```sh
npm test -- --coverage.enabled --coverage.provider=v8 \
  --coverage.include='client/src/**/*.{ts,tsx}' --coverage.include='server/**/*.ts' \
  --coverage.exclude='**/*.test.*' --coverage.reporter=text-summary
```

### Meter work

Five alternating pairs of Chromium runs used the production builds at 1366 × 768, pixel ratio 1, the same ball theme and synthetic input. A virtual clock advanced five seconds per measurement after one second of warm-up or eight seconds of silence. The table shows median counts. Wall-clock speed and battery life were outside this measurement.

| Work in five simulated seconds | Previous | Upgraded |
| --- | ---: | ---: |
| Live frames drawn at a steady 44% | 313 | 313 |
| Live analyser reads at 44% | 313 | 104 |
| Frames drawn after silence settled | 312 | 0 |
| Analyser reads with visuals paused | 312 | 0 |
| Animation callbacks with visuals paused | 624 | 0 |

A resize can still cause a single redraw while paused. The meter continues listening during silence so it can respond to the next sound.

### Offline setup, sound and layout

- Eight cold Chromium installs per cache strategy used the same upgraded assets across desktop and phone sizes. Reusing fresh fingerprinted files reduced network requests for 19 distinct build assets from 23–24 to 19. Every successful install held 29 entries. In a separate two-tab upgrade from `948d7b3`, the new worker waited for both old tabs to close. Saved settings, rooms and an unrelated cache survived.
- Each of four cues was rendered into a 2.2-second mono Web Audio buffer at 48 kHz with 0%, 25%, 50% and 100% volume. Across all four full-volume renders, samples outside ±1 fell from 2,405 to zero. The highest new absolute peak was approximately 0.7773. Zero volume rendered silence. The tests also bound signal energy and peak at four sample rates.
- A 21-minute Chromium run with a generated microphone signal followed by repeated start and stop checks ended all 30 tracks and closed all 30 contexts. No capture resumed on reload. This was a development endurance check on the upgrade, separate from CI.
- A layout sweep covered 144 combinations of screen size, state and text scaling. The longest preset, Indoor Recess, kept at least 14 CSS pixels between the chevron and the edge and more than 5 pixels between the text and chevron in Chromium and Firefox. Separate native zoom checks reached 400%.

The [improvement log](improvements.tsv) records decisions and measurement names. References to local recordings and logs describe the original verification session. Those files are outside the repository.

## Check the classroom hardware

1. Use the intended classroom browser, microphone and speaker with a teacher present. Try the demo first. There should be no microphone indicator.
2. Start the microphone, calibrate during quiet time, then speak from the back of the room. Compare the guide, the message and the trend. The reading is relative to this device.
3. Preview each cue at low volume. Confirm mute, try a brief spike and a sustained crossing, and check that the speaker does not retrigger the meter. Keep background sound off.
4. Project the display. Verify readability, reduced motion, keyboard focus and a screen reader's announcements. Try exiting fullscreen, hiding the tab, disconnecting the input and recovering.
5. Stop the microphone and check the browser's input indicator. Reload the installed page without a network connection and try the demo. Reconnect before checking for an update.
