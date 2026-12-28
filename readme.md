# Netronome

Timing, transport and clock-synchronisation library used by Harmoneasy. The package exports named classes and helpers from [src/index.ts](src/index.ts); there is no default export from the package root. [package.json](package.json) resolves consumers to `dist/`.

## Build and use

From the parent workspace, run `pnpm --filter netronome build:lib` before consuming updated source through package imports.

```ts
import { Timer, TIMER_TYPE_SET_INTERVAL } from "netronome"

const timer = new Timer({ bpm: 120, divisions: 24, bars: 16, type: TIMER_TYPE_SET_INTERVAL })
await timer.startTimer(event => console.log(event.bar, event.divisionsElapsed))
await timer.stopTimer()
```

Without an AudioContext the default engine falls back to a `set-timeout` worker. Asking for a worklet engine by name without one is an error. Call `await timer.destroy()` when you are finished with a timer. It releases the worker or worklet, leaves your AudioContext open and cannot be undone.

For audio scheduling, create/resume the context from a user action:

```ts
import { AudioTimer } from "netronome"

const context = new AudioContext()
await context.resume()
const timer = new AudioTimer(context)
timer.BPM = 120
await timer.startTimer(event => console.log(event.scheduledContextTimeSeconds))
// On teardown: await timer.stopTimer(); await context.close()
```

`createTimer(options)` returns an independent `Timer`; use `bpm`, not an `interval` property. The module-level `startTimer(callback, intervalMs, options)`, `stopTimer`, `getTimer`, `setTimeBetween` and `resetTimer` manage a separate singleton. `intervalMs` is the time between callbacks, whatever the `divisions`.

## Schedule music with Transport

Call this from a user gesture. The example schedules eighth notes on the audio clock and sends a separate playback notification for each beat.

```ts
import { Transport } from 'netronome'

const transport = new Transport({
  bpm: 120, ppq: 96, timeSignature: [4, 4], swing: 0.15, lookaheadMs: 100
})
const ctx = transport.context
const unsubscribe = transport.schedule('8n', ({ audioTime, beat }) => {
  const osc = ctx.createOscillator()
  const envelope = ctx.createGain()
  osc.frequency.value = beat === 0 ? 880 : 440
  envelope.gain.setValueAtTime(0.08, audioTime)
  envelope.gain.exponentialRampToValueAtTime(0.001, audioTime + 0.035)
  osc.connect(envelope).connect(ctx.destination)
  osc.start(audioTime)
  osc.stop(audioTime + 0.04)
})
transport.onBeat(({ bar, beat }) => console.log(bar + 1, beat + 1))
await transport.start()
transport.setTempo(140, { at: 'next-bar' })
// On teardown, call unsubscribe() and await transport.destroy()
```

- `schedule` accepts whole through 64th notes (`1n` to `64n`) when representable at the configured PPQ. Bar and beat are zero-based. Position is in quarter notes. The time signature denominator defines a beat.
- `setTempo` and `setSwing` affect the next unscheduled pulse by default. Pass `{ at: 'next-bar' }` to queue a change. `setPPQ` takes effect at a bar boundary while playing. Swing from 0 to 1 delays the offbeat eighth by that fraction of an eighth and keeps each quarter the same length.
- Use `audioTime` in seconds for Web Audio playback. The scheduling callback runs early. `onBeat` is for UI updates and coalesces missed notifications. A stall beyond the lookahead skips unscheduled notes rather than playing them late. `onDropped(({ notes, from, to }) => ...)` reports how many and which span, in quarter notes. Increase lookahead if it fires.
- During a scheduling callback, new subscriptions begin on the next eligible pulse. Unsubscribing takes effect immediately. After a stall, `onDropped` runs before scheduling resumes.
- `stop()` stops dispatch immediately, even inside a callback. Already scheduled audio belongs to the caller. A new start begins at bar zero. Supply `context` to share an AudioContext. Only internally created contexts are closed by `destroy()`.

## Clock and transport contracts

[TimerOptions and callback types](src/timer-interfaces.ts), [defaults](src/timer-options.ts), [Timer](src/timer.ts) and [AudioTimer](src/timer-audio.ts) define the current API.

- Defaults are 90 BPM, 24 divisions, 16 bars, `elastic-audio-worklet` timing and no synchronisation. Supply an AudioContext for worklet timing. To select the standard worklet explicitly, use `new AudioTimer(context, 'audio-worklet')`.
- To line up timers that start at different moments, give them the same tempo and `sync: { mode: 'local-grid', join: 'next-beat' }`. The first tick waits for that boundary. `join` also accepts `next-bar` (the default, using `beatsPerBar`), `next-tick` and `immediate`. Use `system-epoch-grid` with a `referenceEpochMs` for your own origin. Worklet timers sharing a context align exactly. Alignment with worker timers is approximate. Later tempo changes leave the grid.
- `accurate: true` keeps a timer to real time. It is off by default. Worklet engines follow the audio clock, which stops during a dropout and runs at a slightly different speed from the system clock. An accurate one measures both against wall time, makes up a dropout within about two seconds and eases out smaller differences. Every engine also keeps its beat and bar count when ticks are skipped. Use it to stay with video, MIDI hardware or a wall clock. Leave it off when timing against audio that is already playing, because catching up is an audible jump. Accurate timers on one AudioContext move together. Suspending the context still pauses the timer. It applies from the next start, and `timer.startTimer(callback, { accurate: true })` also sets it.
- `timer.metrics` reports audio health from the elastic engine: `underruns`, `lostTimeMs` and `renderJitterMs`. It updates once a second and is `null` on other engines. Underruns are inferred from wall time, so a system clock adjustment can register as one.
- `divisions` defaults to 24 ticks per quarter note for MIDI clock. Legacy counters wrap `divisionsElapsed` at `divisions`; their `bar` labels do not establish a four-quarter-note musical bar. Network transport has a separate beat-position and quantum contract.
- `Timer.now` uses its clock's units; `AudioTimer.now` and `audioTimeSeconds` use AudioContext seconds. `performanceTimeMs` and the audio/performance conversion helpers explicitly use milliseconds. Keep scheduling in one clock domain.
- Use callback fields such as `scheduledContextTimeSeconds` for scheduled audio when supplied. `expected` remains transport-continuous across live tempo changes; tempo changes affect future spacing.
- `startTimer`, `stopTimer`, `toggleTimer`, `resetTimer`, `setCallback`, `externalTrigger`, `useExternalClock`, `setBPM`, `setTimeBetween` and `setSwing` are instance operations. Maximum configured loop bars: 32. Inspect source for legacy getter units rather than inferring units from names such as `microTempo`.
- Accuracy and callback delivery depend on backend, workload and device. The demo's charts, pulse indicators and click audio are demo features, not guarantees or automatic library output.

## Shared clocks and rooms

[SyncSession](src/sync-session.ts) estimates clock offsets. [NetworkSession](src/network-session.ts) coordinates a leader/follower transport with lookahead scheduling, revisions, transport proposals and latency compensation. The host supplies peer IDs and message routing via `send`; the library does not create Harmoneasy's room UI or choose player parts. [WebRTC synchronization](src/webrtc-sync.ts) supplies additional transport helpers. See [network timeline types](src/network-timeline.ts) for beat positions and quantum semantics.

The network announcement window (`lookaheadMs`, default 600 ms) is separate from the worklet lead (`audioLookaheadMs`, default 100 ms). Reserve 200 ms for network transit when setting the worklet lead and `outputLatencyMs` together. The latter compensates for extra device delay. The demo's sync panel lets you compare four clicks across connected devices and adjust the late device manually.

Peer estimates include offset, round trip and jitter in milliseconds, drift in ppm, lock status and a confidence score. Confidence combines sample count, jitter and round trip on a 0–1 scale. It drops to zero when stale and is a heuristic, not a probability. The peer offset graph compares clock origins. It does not measure acoustic alignment.

## Timing lab

Run `pnpm dev` and choose **Timing lab** in the navigation. Choose BPM, pulses per quarter, duration and a repeatable amount of main-thread load. The lab runs six timers together. It reports callback arrival jitter, drift relative to the first callback, sequence gaps and repetitions. Inspect the distribution and the latest 32 arrival times, or export the raw samples and summary as JSON. Callback delivery includes browser scheduling delays. For audio-grid precision use the deterministic processor tests.

Run `pnpm type-check`, `pnpm exec vitest run` and `pnpm build`. Install Chromium with `pnpm exec playwright install chromium` and run `pnpm test:e2e --project=chromium` to exercise the built demo and package. CI runs these checks and `pnpm lint` before deployment. The separate **Browser tests** workflow runs the package tests in Firefox and WebKit.

## Demo and development

- [Studio](https://designerzen.github.io/netronome/) previews the tempo before playback. **Start now** creates and starts a timer. Select its name to edit settings or clear its measurements. Metronome sound plays on beats. Tick audio plays every pulse.
- [Multi-timer](https://designerzen.github.io/netronome/multi-timer.html) opens with two stopped clocks at 120 and 90 BPM. Run them together, edit the tempo or stop a clock to change its engine.
- [Timing lab](https://designerzen.github.io/netronome/lab.html) compares all six engines and exports the results.

The demo code lives in [demo/](demo/). Use localhost or HTTPS for audio worklets and camera access. For WebRTC, expand **Device sync** and exchange QR codes or links. For local server pairing, run `pnpm signal` and use the same signalling URL and room on both devices. This in-memory server has no authentication and is intended for trusted development networks.

See [test guide](tests/README.md), [integration tests](tests/integration/README.md) and [browser tests](tests/e2e/README.md). Source and tests, rather than old browser-version claims, are the reference for backend behavior.
