# AGENTS.md

## Project

Yap-o-Meter is a classroom voice meter for elementary teachers and students.
It requests microphone access only after a teacher action, analyzes volume locally
in the browser, and displays animated visual feedback for classroom volume.

- Production URL: https://yap.mrhallsclass.com
- Deployment target: owner's Unraid server via Docker/GHCR and a reverse proxy.
- Main flow: start microphone, tune settings, optionally enter display mode, stop microphone.

## Stack

- React 18 + TypeScript + Vite 8.
- The React entry point renders the meter at `/` and `/index.html`, with a recovery page for other application paths.
- Express serves the production bundle, `/api/health`, and JSON `/api/*` 404s.
- Plain CSS, native dialogs and controls, local fonts and an animated canvas.
- npm with `package-lock.json`.
- Vitest, Testing Library, Playwright, axe-core and ESLint flat config.
- Dockerfile and GitHub Actions use Node.js 22.

## Key Files

- `client/src/pages/voice-meter.tsx`: main app state, settings, profiles, display mode, calibration, alerts.
- `client/src/hooks/use-microphone.ts`: microphone lifecycle, Web Audio analyser, cleanup, calibration.
- `client/src/lib/voice-meter-settings.ts`: defaults, presets, sanitization, calibration/profile helpers.
- `client/src/lib/audio-level.ts`: volume calculation helper.
- `client/src/lib/audio-themes.ts` and `alert-player.ts` generate and play local alerts.
- `client/src/hooks/use-meter-feedback.ts` controls the trend, warning and alert timing.
- `client/src/hooks/use-sound-cues.ts` owns preview playback and mute behavior.
- `client/src/components/canvas-visualizer.tsx`: canvas loop, visual themes, reduced-motion rendering.
- `client/src/components/settings-sidebar.tsx` contains the teacher controls and preset picker.
- `client/src/components/room-profiles.tsx` and `client/src/lib/settings-transfer.ts` handle rooms, import review and export.
- `client/src/components/status-panel.tsx`: live status, stop/pause controls, history, calibration review.
- `client/public/sw.js` handles offline navigation. `server/service-worker-build.ts` produces its release ID and asset list during a production build.
- `server/routes.ts`: API health and JSON API 404s.
- `server/app.ts` defines headers, CSP and static routing. `server/production.ts` starts the server and drains connections.

## Commands

- Install: `npm ci`
- Dev server: `npm run dev`
- Lint: `npm run lint`
- TypeScript: `npm run check`
- Tests: `npm run test`
- Install Chromium once with `npx playwright install --only-shell chromium`. Run `npm run test:browser` against the production build.
- Build: `npm run build`
- Production start after build: `npm run start`
- Dependency audit: `npm audit --omit=dev` and `npm audit`
- Compose validation: `docker compose config --quiet`
- Container smoke check: `scripts/check-image.sh yap-o-meter-local` after building that tag

## Environment

- `PORT`: server port, default `5000`.
- `NODE_ENV` is set by the npm scripts and Docker image.
- `DEV_BIND_HOST`: dev bind host, default `127.0.0.1`.
- `DEV_ALLOWED_HOSTS`: comma-separated Vite dev host allowlist.
- `HOST_PORT` sets the Compose host port. It defaults to `PORT`, which defaults to `5000`.

No database, session secret, account system, or persistent server-side store is required.

## Privacy Rules

- Do not request microphone access before a clear in-app teacher action.
- Do not record, store, upload, transmit, or log raw audio.
- Do not add analytics or tracking without explicit approval and a privacy update.
- Keep live volume derived data in memory unless a future product decision explicitly allows persistence.
- Keep settings/profile exports limited to non-sensitive configuration values.
- Preserve true stop behavior: stop tracks, disconnect nodes, close AudioContexts, cancel rAF/timers.
- Keep pause wording clear: pausing visuals is not stopping the microphone.
- Keep service worker behavior and security headers compatible with browser microphone access.

## Development Rules

- Prefer small focused changes that follow the existing React and CSS patterns.
- Keep browser API lifecycle work inside hooks where practical.
- Use `@/` and `@shared/` aliases already configured in Vite/TypeScript/Vitest.
- Use `apply_patch` for manual edits.
- Do not add dependencies without a concrete reason and validation.
- Keep docs accurate when commands, privacy behavior, deployment, or storage behavior changes.
- Check `git status --short` before finishing; do not stage unrelated work.

## Deployment Notes

- GitHub Actions publishes `ghcr.io/hallveticapro/yap-o-meter:main` and a full `sha-<commit>` tag. Verify and deploy the digest recorded for the chosen revision.
- The container listens on `PORT`, defaulting to `5000`. Compose maps the host port to that same internal port.
- Docker image defaults to `NODE_ENV=production`.
- Health check endpoint: `/api/health`.
- Restart policy recommendation: `unless-stopped`.
- Volumes: none required.
- Serve behind HTTPS on Unraid so browser microphone access works.
- Keep the previous digest and configuration for rollback. Check the running image, health endpoint, page and service worker through the proxy after a switch.

## Before Finishing Changes

- Choose checks for the affected behavior: lint/check for source changes, tests for changed behavior, build for client or server output, and `npm run start` after a build when server output changes.
- Run both npm audit commands after dependency changes and Docker/Compose checks when deployment behavior changes.
- Before a release, run the full relevant validation set and record any unavailable checks.
- Update `UPDATES.md` with one line: `YYYY-MM-DD: Short description.`
