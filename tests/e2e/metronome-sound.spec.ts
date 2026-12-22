import { test, expect, type Page } from '@playwright/test'

// Observe the Web Audio calls instead of relying on demo functions being globals.
async function tones(page: Page) {
    return page.evaluate(() => (window as any).tones as { frequency: number; duration: number }[])
}
test.beforeEach(async ({ page }) => {
    await page.goto('./')
    await page.evaluate(() => {
        const log: { frequency: number; duration: number }[] = []
        ;(window as any).tones = log
        const starts = new WeakMap<OscillatorNode, number>()
        const { start, stop } = OscillatorNode.prototype
        OscillatorNode.prototype.start = function (when = 0) {
            starts.set(this, when)
            start.call(this, when)
        }
        OscillatorNode.prototype.stop = function (when = 0) {
            log.push({ frequency: this.frequency.value, duration: Math.round(1000 * (when - starts.get(this)!)) })
            stop.call(this, when)
        }
    })
})

test('metronome is off by default and stays silent until enabled', async ({ page }) => {
    await expect(page.locator('#new-timer-metronome')).not.toBeChecked()
    await page.locator('#quick-start').click()
    await expect(page.locator('.timer-status')).toContainText('ticks')
    expect(await tones(page)).toEqual([])
    await page.locator('.timer-info').click()
    await page.locator('.timer-metronome-toggle').check()
    await expect.poll(async () => (await tones(page)).length).toBeGreaterThan(0)
})

test('metronome plays once per quarter note and tick audio plays every pulse', async ({ page }) => {
    await page.locator('#new-timer-metronome').check()
    await page.locator('#new-timer-tick-audio').check()
    await page.locator('#quick-start').click()
    await page.locator('.timer-info').click()
    await expect(page.locator('.timer-metronome-toggle')).toBeChecked()
    await expect.poll(async () => (await tones(page)).filter(t => t.frequency === 880).length).toBeGreaterThan(1)
    await page.locator('.timer-toggle').click()
    await expect(page.locator('.timer-toggle')).toContainText('Start')
    const played = await tones(page)
    const ticks = played.filter(t => t.frequency === 1200)
    const beats = played.filter(t => t.frequency === 880)
    expect(beats.length).toBe(Math.ceil(ticks.length / 24))
    expect(beats.every(t => t.duration === 100)).toBe(true)
})

test('two timers both produce metronome clicks', async ({ page }) => {
    await page.locator('#new-timer-metronome').check()
    await page.locator('#new-timer-bpm').fill('20')
    await page.locator('#create-timer').click()
    await page.locator('#create-timer').click()
    await page.locator('#start-all').click()
    await expect.poll(async () => (await tones(page)).length).toBe(2)
})
