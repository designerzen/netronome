import { defineConfig } from 'vite'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const configDir = path.dirname(fileURLToPath(import.meta.url))
const certDir = path.resolve(configDir, './certs')
const keyFile = path.join(certDir, 'localhost-key.pem')
const certFile = path.join(certDir, 'localhost.pem')

const hasLocalCerts = fs.existsSync(keyFile) && fs.existsSync(certFile)

export default defineConfig({
  base: '/netronome/',
  plugins: [],
  resolve: {
    alias: {
      // For app build, resolve worker imports to inline version
      './workers/timing.audiocontext.worker.ts': '/src/workers/timing.audiocontext.worker.ts?worker&inline',
      './workers/timing.rolling.worker.ts': '/src/workers/timing.rolling.worker.ts?worker&inline',
      './workers/timing.setinterval.worker.ts': '/src/workers/timing.setinterval.worker.ts?worker&inline',
      './workers/timing.settimeout.worker.ts': '/src/workers/timing.settimeout.worker.ts?worker&inline',
    }
  },
  worker: {
    format: 'es',
    // Build workers as separate files
    rollupOptions: {
      output: {
        entryFileNames: 'timing.[name].worker.js'
      }
    }
  },
  build: {
    // Build demo/test application with HTML entry points
    assetsDir: '', // Put assets at root instead of in subfolder
    rollupOptions: {
      input: {
        main: './index.html',
        lab: './lab.html',
        'multi-timer': './multi-timer.html',
        'workers/timing.audiocontext.worker': './src/workers/timing.audiocontext.worker.ts',
        'workers/timing.rolling.worker': './src/workers/timing.rolling.worker.ts',
        'workers/timing.setinterval.worker': './src/workers/timing.setinterval.worker.ts',
        'workers/timing.settimeout.worker': './src/workers/timing.settimeout.worker.ts'
      },
      output: {
        assetFileNames: '[name].[ext]',
        entryFileNames: '[name].js',
        chunkFileNames: '[name].js'
      }
    },
    target: 'es2020',
    minify: 'terser',
    sourcemap: true,
    outDir: 'dist-demo'
  },
  server: {
    port: 3030,
    open: !process.env.PLAYWRIGHT,
    https: hasLocalCerts && !process.env.PLAYWRIGHT ? {
      key: fs.readFileSync(keyFile),
      cert: fs.readFileSync(certFile)
    } : undefined
  },
  preview: {
    port: 3030
  }
})
