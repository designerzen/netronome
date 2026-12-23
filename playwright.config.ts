import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4189/netronome/'
// The published package runs in every engine. The demo suites measure timing in Chromium.
const packageTests = /(package|audio-start)\.spec\.ts/
export default defineConfig({
    testDir: './tests/e2e',
    // Parallel tests compete for the CPU and distort each other's timing.
    workers: 1,
    // Shared CI machines stall for longer than some timing limits allow.
    retries: process.env.CI ? 2 : 0,
    reporter: process.env.CI ? [['list'], ['github']] : 'list',
    use: { baseURL },
    projects: [
        { name: 'chromium', testIgnore: /audio-start\.spec\.ts/, use: { browserName: 'chromium' } },
        { name: 'firefox', testMatch: packageTests, use: { browserName: 'firefox' } },
        { name: 'webkit', testMatch: packageTests, use: { browserName: 'webkit' } },
    ],
    webServer: {
        command: 'pnpm exec vite ' + (process.env.TEST_DEV ? '' : 'preview ') + '--host 127.0.0.1 --port 4189 --strictPort',
        url: baseURL,
        env: { PLAYWRIGHT: '1' },
    },
})
