import { join } from 'node:path'
import { test, expect } from '@playwright/test'

test('all six backends deliver measured ticks and export their samples', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('./')
    await expect(page.locator('#new-timer-worker')).toHaveValue('elastic-audio-worklet')
    await page.locator('a[href$="lab.html"]').click()
    await expect(page.locator('#focus')).toHaveValue('elastic-audio-worklet')
    await page.locator('#duration').selectOption('5')
    await page.locator('#run').click()
    await expect(page.locator('#status')).toContainText('Complete', { timeout: 12000 })
    const rows = page.locator('tbody tr')
    await expect(rows).toHaveCount(6)
    const download = page.waitForEvent('download')
    await page.locator('#save').click()
    const file = await download
    const { readFile } = await import('node:fs/promises')
    const report = JSON.parse(await readFile(await file.path(), 'utf8'))
    expect(report.results).toHaveLength(6)
    for (const result of report.results) {
        expect(result.error, result.type).toBe('')
        expect(result.count, result.type).toBeGreaterThan(150)
        expect(result.repeated, result.type).toBe(0)
        expect(result.p95, result.type).toBeGreaterThanOrEqual(0)
        expect(result.samples[48].expectedMs, result.type).toBeCloseTo(1000, 3)
    }
    expect(errors).toEqual([])
})

test('high resolution clocks keep their grid under main-thread load', async ({ page }) => {
    await page.goto('lab.html')
    await page.locator('#duration').selectOption('5')
    await page.locator('#resolution').selectOption('960')
    await page.locator('#load').selectOption('20')
    await page.locator('#run').click()
    await expect(page.locator('#status')).toContainText('Complete', { timeout: 12000 })
    const rows = await page.locator('tbody tr').evaluateAll(rows => rows.map(row =>
        Array.from(row.querySelectorAll('td'), cell => cell.textContent)))
    for (const [type, ticks, , repeated] of rows) {
        expect(Number(ticks), type).toBeGreaterThan(6500)
        expect(Number(repeated), type).toBe(0)
    }
})

test('latency calibration and mobile layout', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('./')
    await page.locator('.calibration summary').click()
    await page.locator('#check-delay').click()
    await expect(page.locator('#latency-info')).toContainText('Browser output latency')
    await page.goto('lab.html')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('built package delivers network pulses with configurable scheduling lead', async ({ page }) => {
    await page.route(/\/pkg\/[\w.-]+\.js$/, route => {
        const name = new URL(route.request().url()).pathname.split('/').pop()!
        return route.fulfill({ path: join('dist', name), contentType: 'text/javascript' })
    })
    await page.goto('lab.html')
    const result = await page.evaluate(async () => {
        const entry = '/pkg/index.js'
        const { AudioTimer, NetworkSession, Transport } = await import(entry)
        const context = new AudioContext()
        await context.resume()
        const transport = new Transport({ context })
        const notes: number[] = []
        transport.schedule('8n', ({ audioTime }: { audioTime: number }) => notes.push(audioTime))
        await transport.start()
        const timer = new AudioTimer(context)
        const ticks: number[] = []
        const leads: number[] = []
        timer.setCallback((event: { intervals: number; scheduledContextTimeSeconds: number; contextTimeSeconds: number }) => {
            ticks.push(event.intervals)
            leads.push(event.scheduledContextTimeSeconds - event.contextTimeSeconds)
        })
        const session = new NetworkSession(timer, { peerId: 'host', leaderId: 'host', send() {}, audioLookaheadMs: 65 })
        await session.start()
        session.setTransport({ playing: true, divisions: 960, bpm: 120 })
        await new Promise(resolve => setTimeout(resolve, 1500))
        await session.destroy()
        await timer.unsetTimingWorker()
        await transport.destroy()
        await context.close()
        const gaps = ticks.flatMap((id, i) => id === (ticks[i - 1] ?? -1) + 1 ? [] : [[ticks[i - 1], id]])
        return { count: ticks.length, gaps: gaps.slice(0, 10), lead: leads[0], notes }
    })
    expect(result.count).toBeGreaterThan(500)
    expect(result.gaps).toEqual([])
    expect(result.lead).toBeCloseTo(.065, 2)
    expect(result.notes[1] - result.notes[0]).toBeCloseTo(.25, 6)
})
