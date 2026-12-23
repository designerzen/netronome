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

test('the first tick follows the audio clock', async ({ page, browser }) => {
    const runs = await page.evaluate(async () => {
        const { AudioTimer } = await import('/pkg/index.js' as string)
        const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
        const measure = async (settle: number) => {
            const context = new AudioContext()
            const began = performance.now()
            const since = () => Math.round(performance.now() - began)
            const states: string[] = [context.state]
            context.addEventListener('statechange', () => states.push(`${context.state}@${since()}`))
            // Longest time the clock stood still, and when it first moved.
            let moved = -1, last = context.currentTime, changed = 0, longestStill = 0
            const watch = setInterval(() => {
                if (context.currentTime === last) return
                if (moved < 0) moved = since()
                else longestStill = Math.max(longestStill, since() - changed)
                last = context.currentTime
                changed = since()
            }, 2)
            await context.resume()
            const resumed = since()
            await wait(settle)
            const timer = new AudioTimer(context)
            let ticks = 0, firstTick = -1, firstTickAudio = -1
            const called = since()
            await timer.startTimer((event: any) => {
                if (ticks++) return
                firstTick = since()
                firstTickAudio = event.contextTimeSeconds
            })
            const started = since()
            for (let i = 0; i < 80 && !ticks; i++) await wait(100)
            await wait(1000)
            clearInterval(watch)
            const result = { settle, resumed, moved, called, started, firstTick, firstTickAudio, ticks,
                longestStill, clock: context.currentTime, elapsed: since(), rate: context.sampleRate,
                latency: context.baseLatency, states }
            await timer.destroy()
            await context.close()
            return result
        }
        // The first context on a page is a cold start. The rest show whether it was a one-off.
        return [await measure(0), await measure(0), await measure(2000)]
    })
    for (const run of runs) {
        console.log(`
::notice title=Audio start-up, ${browser.browserType().name()} ${browser.version()}::${JSON.stringify(run)}`)
    }
    for (const { ticks } of runs) expect(ticks).toBeGreaterThan(0)
})
