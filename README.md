# Yap-o-Meter

[Open Yap-o-Meter](https://yap.mrhallsclass.com/) to show a class how loud the room sounds. Students see the same simple cue on a projector, tablet or laptop. A teacher chooses the activity, limit and feedback.

## Try it with a class

1. Choose **Try demo**. Move the volume slider past the dashed line to see how the class message and the bouncing characters change. This works without microphone permission.
2. Open **Settings** and choose a classroom activity. The limit, sensitivity and sound setting change together. Use **Themes** for the twelve scenes or turn on **Reduced motion** under **Classroom** for a still display.
3. Choose **Start microphone** and allow access. If the meter seems unusually high or low, choose **Calibrate room** during three quiet seconds. Review the current and suggested settings before applying them. The percentage depends on the microphone and its position. Use it as a relative classroom guide. It does not measure decibels.
4. Choose **Display mode** to hide the teacher controls. Use **Exit** or Escape to return. The classroom layout still works when the browser declines fullscreen.
5. Choose **Stop mic** when class ends. **Pause visuals** suspends feedback and leaves the microphone on. **Stop mic** releases it and clears the trend.

### Pick a starting point

| Activity | Limit | Sensitivity | Sound |
| --- | ---: | ---: | --- |
| Silent Work | 42% | 6 | On |
| Partner Talk | 58% | 5 | On |
| Group Work | 70% | 5 | On |
| Transitions | 82% | 4 | Off |
| Indoor Recess | 92% | 3 | Off |

Adjust the limit for the room. A brief sound can move the characters without triggering an alert. A sustained crossing can play a soft shush, three dings, a chime or a school bell. **Sound** lets you preview and stop a cue, set the volume or mute it. Zero volume silences previews too. Automatic alerts pause while settings are open. The visual warning still works when muted.

### Save or move a classroom setup

Use **Settings → Rooms** to name and save up to twelve setups in this browser. Choose a saved room to apply it. Export a backup before clearing browser data or changing devices. The JSON file contains preferences, room names and profile metadata. Use room names that leave out personal details.

Choose **Import** to review a file up to 100 KB. Applying a backup with rooms replaces the saved room list. Cancel leaves the list alone. If the browser blocks storage, your changes still work for this visit. Export them before you leave.

## Privacy and offline use

The meter waits for a teacher to start the microphone on every visit, even after the browser grants permission. It analyzes volume locally with Web Audio. It never records, stores or sends microphone audio. There are no accounts, analytics or tracking scripts.

- The optional trend holds up to 60 one-second readings in memory. It pauses when the page is hidden, the teacher adjusts settings or the meter is paused. The browser can still show its microphone indicator. Use **Stop mic** to turn it off.
- Preferences and room profiles use `localStorage`. Other tabs can update the room list without changing the active meter's settings. Export files exclude volume readings.
- Visit the production site online first. After the service worker finishes installing, the classroom page, artwork, fonts and credits can load offline. Close older tabs to let a waiting update take over. Browser storage limits and school policies can affect offline availability.
- Use HTTPS for hosted deployments. Local development works on loopback. If a school browser blocks capture, check the site's microphone permission, the system input and device policy. Demo mode remains available.

## Run locally

Use a current Node.js 22 release and npm 10 or newer. The package also accepts Node 20.19 and Node 22.12 or later. One lint dependency warns on Node 22.12. Use 22.13 or later on the 22 series for an install without that warning.

```sh
npm ci
npm run dev
```

Open [the development server](http://127.0.0.1:5000/). Production uses the compiled application and service worker.

```sh
npm run lint
npm run check
npm test
npm audit --omit=dev
npm audit
npx playwright install --only-shell chromium
npm run test:browser
npm run start
```

The browser check builds the app, uses a generated input on a temporary loopback server and shuts that server down to test offline use. To run the production server without that check, run `npm run build` before `npm run start`. See [verification and regression coverage](docs/verification.md) for browser setup, measurements and checks on classroom devices.

| Variable | Use |
| --- | --- |
| `PORT` | Server port, default `5000` |
| `HOST_PORT` | Compose host port, defaults to the value of `PORT` |
| `DEV_BIND_HOST` | Development bind address, default `127.0.0.1` |
| `DEV_ALLOWED_HOSTS` | Optional comma-separated list of extra Vite development hosts |
| `NODE_ENV` | Set by the npm scripts and container |

The server has no database, credentials or persistent data directory. The production process listens on all interfaces inside the container.

## Build and verify a container

```sh
docker build -t yap-o-meter-local .
scripts/check-image.sh yap-o-meter-local
docker compose config --quiet
HOST_PORT=5050 docker compose up --build -d
curl -fsS http://127.0.0.1:5050/api/health
```

The health endpoint returns `{"status":"ok"}`. The image runs as an unprivileged user and accepts a read-only filesystem. It includes the compiled client and production server dependencies. No volumes are required. Use `docker compose down` to stop the local Compose project.

## Release through GHCR and Unraid

[GitHub Actions](.github/workflows/build-and-deploy.yml) checks the app and runs the container on native amd64 and arm64 runners. Pull requests only verify changes. After verification, pushes to `main`, `master` and version tags publish a multi-platform image to `ghcr.io/hallveticapro/yap-o-meter`. The workflow records the revision and digest in its summary. The default branch also publishes `latest`. Publishing an image and updating the running Unraid container are separate steps.

1. Confirm the target host, repository and merged revision. Record the current digest, ports, restart policy and container settings before switching. Keep the previous image available.
2. Resolve `sha-<full-commit>` and compare its digest to the workflow summary. Pull by digest, check the platform image and smoke-test it on an unused loopback port. Authenticate to GHCR first if package access is restricted.
3. Use the existing Unraid template with its chosen host port, bridge network, internal `PORT=5000` and `unless-stopped` restart policy. Verify that the recreated container uses the approved image. A moving tag such as `:main` can change between verification and startup.
4. Check container health, the public [health endpoint](https://yap.mrhallsclass.com/api/health), the homepage, its script and `/sw.js`. Open a fresh browser and try the demo. If a check fails, restore the previous digest with the same settings and repeat the checks.

Forward HTTPS to the configured host port. Preserve the application's same-origin microphone policy, content security policy, frame blocking, no-referrer and content-type protections. Configure HSTS at the reverse proxy after validating the domain and certificate. Let browsers revalidate HTML and the worker. Only fingerprinted build assets should have long immutable cache lifetimes.

Keep the HTML response’s `no-transform` directive at the proxy. It asks intermediaries to preserve the page and prevents [automatic analytics script injection](https://developers.cloudflare.com/web-analytics/get-started/) on Cloudflare. Compare the public browser response with the image’s `index.html` after a release. Leave `script-src 'self'` in place.

## Credits

The app bundles Fredoka and Nunito and uses adapted Twemoji artwork. See the [credits and license notices](client/public/credits.txt). The [improvement log](docs/improvements.tsv) records the audit, decisions and verification for this upgrade.

## Connect

- GitHub: [hallveticapro/yap-o-meter](https://github.com/hallveticapro/yap-o-meter)
- Threads: [@hallveticapro](https://www.threads.net/@hallveticapro)
- Instagram: [@hallveticapro](https://www.instagram.com/hallveticapro)
- TikTok: [@hallveticapro](https://www.tiktok.com/@hallveticapro)

Created by Andrew Hall for classroom use.
