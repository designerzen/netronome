import { test, expect, type Page } from '@playwright/test'

const bpm = 120
const ticksPerSecond = bpm * 24 / 60

async function createTimer(page: Page, accurate: boolean, tempo = bpm) {
  await page.locator('#new-timer-name').fill(accurate ? 'Accurate' : 'Standard')
  await page.locator('#new-timer-bpm').fill(String(tempo))
  await page.locator('#new-timer-accurate').setChecked(accurate)
  await page.locator('#create-timer').click()
}

async function blockMainThread(page: Page, durationMs: number) {
  await page.evaluate(duration => {
    const until = performance.now() + duration
    while (performance.now() < until) { /* simulate a long task */ }
  }, durationMs)
}

function ticks(page: Page) {
  return page.locator('.timer-stat-value').nth(2)
}

// Drift includes the time a callback waits in the main thread's message queue.
// Measure recovery on fresh samples after the queued ticks have arrived.
async function recoveryDrift(page: Page) {
  await page.locator('.timer-detail-clear').click()
  await expect.poll(async () => Number(await ticks(page).textContent())).toBeGreaterThanOrEqual(12)
  return Math.abs(parseFloat(await page.locator('.timer-stat-value').nth(1).innerText()))
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('accurate mode keeps the beat through two seconds of heavy load', async ({ page }) => {
  await page.locator('#new-timer-cpu-stress').check()
  await createTimer(page, true)
  await page.locator('.timer-info').click()
  await page.locator('.timer-toggle').click()
  await expect.poll(async () => Number(await ticks(page).textContent())).toBeGreaterThan(0)
  const before = Number(await ticks(page).textContent())
  await blockMainThread(page, 2000)
  await expect.poll(async () => Number(await ticks(page).textContent()) - before, { timeout: 900 })
    .toBeGreaterThanOrEqual(2 * ticksPerSecond - 1)
  const lag = await page.locator('.timer-stat-value').first().innerText()
  expect(Math.abs(parseFloat(lag))).toBeLessThan(1000 / ticksPerSecond)
  expect(await recoveryDrift(page)).toBeLessThan(50)
})

test('standard and accurate clocks recover from the same main-thread stall', async ({ page }) => {
  await page.locator('#new-timer-cpu-stress').check()
  await createTimer(page, false)
  await createTimer(page, true)
  await page.locator('#start-all').click()
  const rows = page.locator('.timer-status')
  await expect(rows).toHaveText([/[1-9]\d* ticks/, /[1-9]\d* ticks/])
  await blockMainThread(page, 1500)
  const drift = []
  for (const row of await page.locator('.timer-info').all()) {
    await row.click()
    await expect.poll(async () => Number(await ticks(page).textContent()), { timeout: 900 })
      .toBeGreaterThanOrEqual(1.5 * ticksPerSecond - 1)
    drift.push(await recoveryDrift(page))
  }
  // Both modes use the same render clock. Allow a pulse of variation in UI delivery.
  expect(Math.max(...drift)).toBeLessThan(50)
  expect(drift[1]).toBeLessThanOrEqual(drift[0] + 1000 / ticksPerSecond)
})

test('accurate mode recovers from burst CPU spikes', async ({ page }) => {
  await createTimer(page, true)
  await page.locator('.timer-info').click()
  await page.locator('.timer-toggle').click()
  await expect(page.locator('.timer-status')).toHaveText(/[1-9]\d* ticks/)
  for (let i = 0; i < 2; i++) {
    await blockMainThread(page, 500)
    expect(await recoveryDrift(page)).toBeLessThan(100)
  }
})

test('accurate mode continues ticking with sustained load and sound enabled', async ({ page }) => {
  await page.locator('#new-timer-cpu-stress').check()
  await page.locator('#new-timer-metronome').check()
  await createTimer(page, true, 140)
  await page.locator('.timer-info').click()
  await page.locator('.timer-toggle').click()
  let previous = 0
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(500)
    const current = Number(await ticks(page).textContent())
    expect(current).toBeGreaterThan(previous)
    previous = current
  }
  expect(previous).toBeGreaterThan(140)
})
