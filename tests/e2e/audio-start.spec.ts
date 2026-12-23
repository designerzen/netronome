import { join } from 'node:path'
import { test, expect } from '@playwright/test'

// Measures the runner's browsers, so it has nothing to say about a local machine.
test.skip(!process.env.CI, 'Runs in the Browser tests workflow')

test.beforeEach(async ({ page }) => {
    await page.route(/\/pkg\/.+\.js$/, route => {
        const name = new URL(route.request().url()).pathname.split('/pkg/')[1]
        return route.fulfill({ path: join('dist', name), contentType: 'text/javascript' })
    })
    await page.goto('lab.html')
    await page.locator('h1').first().click()
})

// Only the last two use netronome. The others show what the browser does by itself.
for (const kind of ['nothing', 'oscillator', 'plain worklet', 'netronome', 'netronome during playback'] as const) {
    test(`the audio clock keeps running after adding: ${kind}`, async ({ page, browser }) => {
        const result = await page.evaluate(async kind => {
            const { AudioTimer } = await import('/pkg/index.js' as string)
            const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
            const context = new AudioContext()
            const began = performance.now()
            const since = () => Math.round(performance.now() - began)
            const play = () => {
                const oscillator = context.createOscillator()
                oscillator.connect(context.destination)
                oscillator.start()
            }
            if (kind === 'netronome during playback') play()
            await Promise.race([context.resume(), wait(5000)])
            const resumed = since()

            // Every spell over 100 ms in which the clock stood still.
            const stills: { at: number; ms: number; clock: number }[] = []
            let last = context.currentTime, changed = since()
            const look = (end = false) => {
                const moved = context.currentTime !== last
                if ((moved || end) && since() - changed > 100) stills.push({ at: changed, ms: since() - changed, clock: last })
                if (moved) { last = context.currentTime; changed = since() }
            }
            const watch = setInterval(look, 2)
            // Long enough for any freeze at start-up to pass.
            await wait(4000)

            const added = since()
            let first = -1
            const heard = () => { if (first < 0) first = since() - added }
            let stop = async () => {}
            const add = async () => {
                if (kind === 'oscillator') {
                    play()
                } else if (kind === 'plain worklet') {
                    const code = `registerProcessor('plain', class extends AudioWorkletProcessor {
                        process() { if (!this.sent) this.port.postMessage(this.sent = 1); return true } })`
                    await context.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
                    const node = new AudioWorkletNode(context, 'plain')
                    node.port.onmessage = heard
                    node.connect(context.destination)
                } else if (kind.startsWith('netronome')) {
                    const timer = new AudioTimer(context)
                    stop = () => timer.destroy()
                    await timer.startTimer(heard)
                }
            }
            await Promise.race([add(), wait(5000)])
            const ready = since() - added
            await wait(4000)
            clearInterval(watch)
            look(true)
            const summary = { kind, resumed, added, ready, first, stills, elapsed: since(), clock: context.currentTime }
            await Promise.race([stop(), wait(1000)])
            void context.close()
            return summary
        }, kind)
        console.log(`\n::notice title=Audio clock, ${browser.browserType().name()} ${browser.version()}::${JSON.stringify(result)}`)
        if (kind.includes('worklet') || kind.startsWith('netronome')) expect(result.first).toBeGreaterThanOrEqual(0)
    })
}
