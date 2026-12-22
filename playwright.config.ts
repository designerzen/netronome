import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4189/netronome/'
export default defineConfig({
    testDir: './tests/e2e',
    use: { baseURL },
    webServer: {
        command: 'pnpm exec vite ' + (process.env.TEST_DEV ? '' : 'preview ') + '--host 127.0.0.1 --port 4189 --strictPort',
        url: baseURL,
        env: { PLAYWRIGHT: '1' },
    },
})
