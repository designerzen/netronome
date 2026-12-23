# Browser tests

These run against the production build. Playwright starts the preview server itself.

```bash
pnpm build
pnpm exec playwright install chromium firefox webkit
pnpm test:e2e --project=chromium
pnpm test:e2e --project=firefox
```

Use `pnpm test:e2e:ui` for the interactive runner. Set `TEST_DEV=1` to test the dev server.

| File | Covers |
|------|--------|
| `package.spec.ts` | The published files in `dist/`: engine fallback, intervals, sync, underruns, dropped notes and teardown. Runs in all three browsers. |
| `audio-start.spec.ts` | Whether the audio clock of the runner's Firefox and WebKit stalls when a timer, a plain worklet or an oscillator is added. Runs only in CI. |
| `timing-lab.spec.ts` | All six engines, 960 PPQ under load, network pulses from the built package |
| `demo.spec.ts` | Studio, multi-timer and phone layouts |
| `accuracy-under-duress.spec.ts` | Tick delivery and recovery when the page blocks |
| `timing-basic.spec.ts`, `timing-accuracy.spec.ts`, `metronome-sound.spec.ts` | Studio controls, statistics and sound |
| `worker-types.spec.ts` | Starting, stopping and measuring each engine |
| `https-server.spec.ts` | Local certificate setup. Skipped until you run `pnpm cert`. |

The **Browser tests** workflow runs Firefox and WebKit on GitHub. Start it by hand from the Actions tab to repeat a run. The deployment workflow runs Chromium.

Playwright's WebKit build for Windows has no Web Audio, so audio tests skip there. Callback arrival times depend on machine load. Exact grid checks live in `tests/unit/processor-grid.test.ts`.
