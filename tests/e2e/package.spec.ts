import { join } from 'node:path'
import { test, expect, type Page } from '@playwright/test'

// These load the published files from dist/, as a consumer would.
test.beforeEach(async ({ page }) => {
    await page.route(/\/pkg\/.+\.js$/, route => {
        const name = new URL(route.request().url()).pathname.split('/pkg/')[1]
        return route.fulfill({ path: join('dist', name), contentType: 'text/javascript' })
    })
    await page.goto('lab.html')
    // A real click, so every browser lets the page start audio.
    await page.locator('h1').first().click()
})

// On Linux, Playwright's WebKit stops the audio clock for up to two seconds when any
// worklet is added (see audio-start.spec.ts), so wait for ticks rather than a fixed time.
// Its build for Windows has no Web Audio.
async function needsWebAudio(page: Page) {
    test.skip(!await page.evaluate(() => 'AudioContext' in window), 'Web Audio is unavailable')
}

test('a timer runs without an audio context', async ({ page }) => {
    const result = await page.evaluate(async () => {
        const { Timer } = await import('/pkg/index.js' as string)
        const timer = new Timer({ bpm: 120, divisions: 24 })
        let ticks = 0
        const called = performance.now()
        // Loading the worker can take a while on a cold start, so count from the first tick.
        const startup = await new Promise<number>(resolve => {
            // Starting twice must not attach two engines.
            void timer.startTimer(() => { if (!ticks++) resolve(performance.now() - called) })
            void timer.start()
        })
        await new Promise(resolve => setTimeout(resolve, 1000))
        await timer.destroy()
        const refused = await new Timer({ type: 'audio-worklet' }).start().catch((error: Error) => error.message)
        return { ticks, startup, type: timer.options.type, refused }
    })
    expect(result.type).toBe('set-timeout')
    expect(result.ticks).toBeGreaterThan(35)
    expect(result.ticks).toBeLessThan(52)
    expect(result.refused).toContain('needs an AudioContext')
})

test('startTimer calls back at the interval it is given', async ({ page }) => {
    const gaps = await page.evaluate(async () => {
        const { startTimer, setTimeBetween, stopTimer } = await import('/pkg/index.js' as string)
        const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
        let expected: number[] = []
        startTimer((event: { expected: number }) => expected.push(event.expected), 200)
        await wait(1100)
        const first = expected[2] - expected[1]
        setTimeBetween(50)
        await wait(100)
        expected = []
        await wait(400)
        stopTimer()
        return [first, expected[2] - expected[1]]
    })
    expect(gaps[0]).toBeCloseTo(.2, 3)
    expect(gaps[1]).toBeCloseTo(.05, 3)
})

test('synchronised timers share a beat whenever they start', async ({ page }) => {
    await needsWebAudio(page)
    const result = await page.evaluate(async () => {
        const { Timer } = await import('/pkg/index.js' as string)
        const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
        const waitFor = async (done: () => boolean) => { for (let i = 0; i < 800 && !done(); i++) await wait(10) }
        const audioContext = new AudioContext()
        await audioContext.resume()
        const distance = (a: number, b: number, period: number) => {
            const gap = Math.abs(a - b) % period
            return Math.min(gap, period - gap)
        }
        const run = async (type: string, sync?: object) => {
            const timers = [0, 1].map(() => new Timer({ bpm: 120, divisions: 4, type, audioContext, sync }))
            const beats: number[][] = [[], []]
            timers.forEach((timer, i) => timer.setCallback((event: any) => {
                if (event.intervals % 4) return
                beats[i].push(event.scheduledContextTimeSeconds ?? performance.now() / 1000)
            }))
            await timers[0].start()
            await waitFor(() => beats[0].length > 0)
            const later = audioContext.currentTime + .17
            await waitFor(() => audioContext.currentTime >= later)
            await timers[1].start()
            const armed = timers[1].isRunning
            await waitFor(() => beats.every(b => b.length >= 3))
            await Promise.all(timers.map(timer => timer.destroy()))
            return { armed, counts: beats.map(b => b.length),
                // Worker beats are timed on arrival, so take the least delayed pair.
                offset: Math.min(...beats[1].map((beat, n) => distance(beats[0].at(-1 - n) ?? Infinity, beat, .5))) }
        }
        const sync = { mode: 'local-grid', join: 'next-beat' }
        const results = { worker: await run('set-timeout', sync), worklet: await run('elastic-audio-worklet', sync),
            free: await run('elastic-audio-worklet') }
        await audioContext.close()
        return results
    })
    expect(result.worklet.offset).toBeLessThan(.0001)
    expect(result.worker.offset).toBeLessThan(.02)
    expect(result.free.offset).toBeGreaterThan(.1)
    for (const { counts } of Object.values(result)) expect(Math.min(...counts)).toBeGreaterThanOrEqual(2)
})

test('the default engine reports audio underruns', async ({ page }) => {
    await needsWebAudio(page)
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const result = await page.evaluate(async () => {
        const { AudioTimer } = await import('/pkg/index.js' as string)
        const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
        const context = new AudioContext()
        await context.resume()
        const code = `registerProcessor('stall', class extends AudioWorkletProcessor {
            constructor() { super(); this.port.onmessage = ({ data }) => {
                const until = Date.now() + data; while (Date.now() < until); } }
            process() { return true } })`
        await context.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
        const stall = new AudioWorkletNode(context, 'stall')
        stall.connect(context.destination)
        const timer = new AudioTimer(context)
        await timer.start()
        await wait(2500)
        const healthy = timer.metrics
        // Time spent suspended is not lost.
        await context.suspend()
        await wait(300)
        await context.resume()
        await wait(2300)
        // Rendering is bursty, so the smallest gap between the clocks is the true one.
        const clockGap = async () => {
            let gap = Infinity
            for (let i = 0; i < 100; i++) {
                gap = Math.min(gap, performance.now() - context.currentTime * 1000)
                await wait(4)
            }
            return gap
        }
        const before = await clockGap()
        const resumed = timer.metrics
        stall.port.postMessage(400)
        await wait(2500)
        const lost = await clockGap() - before
        const stalled = timer.metrics
        await timer.destroy()
        await context.close()
        return { healthy, resumed, stalled, lost }
    })
    expect(errors).toEqual([])
    expect(result.healthy.renderJitterMs).toBeGreaterThan(0)
    expect(result.resumed.underruns).toBe(result.healthy.underruns)
    // A real device loses the stalled audio. CI's simulated one catches up and loses nothing.
    expect(Math.abs(result.stalled.lostTimeMs - result.resumed.lostTimeMs - result.lost)).toBeLessThan(40)
    if (result.lost > 50) expect(result.stalled.underruns).toBeGreaterThan(result.resumed.underruns)
})

test('accurate timers make up a dropout together', async ({ page }) => {
    await needsWebAudio(page)
    const result = await page.evaluate(async () => {
        const { Timer } = await import('/pkg/index.js' as string)
        const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
        const audioContext = new AudioContext()
        await audioContext.resume()
        const code = `registerProcessor('stall', class extends AudioWorkletProcessor {
            constructor() { super(); this.port.onmessage = ({ data }) => {
                const until = Date.now() + data; while (Date.now() < until); } }
            process() { return true } })`
        await audioContext.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
        const stall = new AudioWorkletNode(audioContext, 'stall')
        stall.connect(audioContext.destination)

        const sync = { mode: 'local-grid', join: 'next-beat' }
        const options = { bpm: 120, divisions: 24, audioContext, sync }
        const last = new Map<string, any>()
        const follow = async (name: string, timer: any, accurate: boolean) => {
            await timer.startTimer((event: any) => last.set(name, event), { accurate, sync })
            return timer
        }
        const elastic = await follow('elastic', new Timer(options), true)
        const timers = [elastic, await follow('standard', new Timer({ ...options, type: 'audio-worklet' }), true),
            await follow('plain', new Timer(options), false)]
        await wait(2500)
        // Smallest distance of each grid behind the page clock.
        const behind = async () => {
            const low: Record<string, number> = {}
            for (let i = 0; i < 100; i++) {
                for (const [name, event] of last) {
                    const gap = performance.now() - audioContext.currentTime * 1000
                        + (event.scheduledContextTimeSeconds - event.intervals / 48) * 1000
                    low[name] = Math.min(low[name] ?? Infinity, gap)
                }
                await wait(4)
            }
            return low
        }
        const before = await behind()
        stall.port.postMessage(400)
        await wait(3000)
        const after = await behind()
        // A timer that joins after the correction lands on the corrected beat.
        timers.push(await follow('late', new Timer(options), true))
        await wait(1200)
        const apart = (a: string, b: string) => {
            const [first, second] = [a, b].map(name => last.get(name))
                .map(event => event.scheduledContextTimeSeconds - event.intervals / 48)
            const gap = Math.abs(first - second) % .5
            return Math.min(gap, .5 - gap)
        }
        const together = [apart('elastic', 'standard'), apart('elastic', 'late')]
        await Promise.all(timers.map(timer => timer.destroy()))
        await audioContext.close()
        const moved = (name: string) => after[name] - before[name]
        return { together, elastic: moved('elastic'), standard: moved('standard'), plain: moved('plain') }
    })
    expect(Math.max(...result.together)).toBeLessThan(.0001)
    // The plain timer falls behind by whatever the device lost, which is nothing on CI's simulated one.
    expect(Math.abs(result.elastic)).toBeLessThan(20)
    expect(Math.abs(result.standard)).toBeLessThan(20)
    if (result.plain > 50) expect(result.elastic).toBeLessThan(result.plain / 2)
})

test('Transport accounts for every note lost to a stall', async ({ page }) => {
    await needsWebAudio(page)
    const result = await page.evaluate(async () => {
        const { Transport } = await import('/pkg/index.js' as string)
        const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
        const waitFor = async (done: () => boolean) => { for (let i = 0; i < 800 && !done(); i++) await wait(10) }
        const transport = new Transport()
        const played: number[] = []
        const drops: { notes: number; from: number; to: number }[] = []
        transport.schedule('16n', (event: { position: number }) => played.push(event.position))
        transport.onDropped((drop: { notes: number; from: number; to: number }) => drops.push(drop))
        await transport.start()
        // Two beats, so the audio clock is running when the page stalls.
        await waitFor(() => played.length > 8)
        const until = performance.now() + 1000
        while (performance.now() < until) { /* stall the page */ }
        await wait(500)
        await transport.destroy()
        return { expected: played.at(-1)! * 4 + 1, played: played.length, drops }
    })
    const dropped = result.drops.reduce((sum, drop) => sum + drop.notes, 0)
    expect(dropped).toBeGreaterThan(0)
    expect(result.played + dropped).toBe(result.expected)
})

test('destroy stops a timer for good and leaves the context open', async ({ page }) => {
    await needsWebAudio(page)
    const result = await page.evaluate(async () => {
        const { AudioTimer } = await import('/pkg/index.js' as string)
        const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
        const waitFor = async (done: () => boolean) => { for (let i = 0; i < 800 && !done(); i++) await wait(10) }
        const context = new AudioContext()
        const timer = new AudioTimer(context)
        let ticks = 0
        await timer.start(() => ticks++)
        await waitFor(() => ticks > 4)
        await timer.destroy()
        await timer.destroy()
        const before = ticks
        await wait(300)
        const error = await timer.start().catch((reason: Error) => reason.message)
        const state = context.state
        await context.close()
        return { before, after: ticks, running: timer.isRunning, error, state }
    })
    expect(result.before).toBeGreaterThan(0)
    expect(result.after).toBe(result.before)
    expect(result).toMatchObject({ running: false, error: 'This timer has been destroyed', state: 'running' })
})
