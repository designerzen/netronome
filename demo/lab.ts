import './shell'
import './lab.css'
import Timer from '../src/timer'
import { DEFAULT_TIMER_TYPE, TIMER_TYPE_OPTIONS, type TimerType } from '../src/timer-types'
import { PPQ_OPTIONS } from '../src/ppq'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const value = (id: string) => Number(el<HTMLInputElement>(id).value)
const focus = el<HTMLSelectElement>('focus')
const status = el('status')
const progress = document.querySelector('progress')!
const body = document.querySelector('tbody')!
const run = el<HTMLButtonElement>('run')
const stop = el<HTMLButtonElement>('end')
const save = el<HTMLButtonElement>('save')
const settings = el<HTMLFieldSetElement>('settings')
for (const ppq of PPQ_OPTIONS) el<HTMLSelectElement>('resolution').add(new Option(String(ppq)))
for (const type of TIMER_TYPE_OPTIONS) focus.add(new Option(type))
focus.value = DEFAULT_TIMER_TYPE

type Sample = { tick: number; expectedMs: number; receivedMs: number; jitterMs: number }
class Series {
    samples: Sample[] = []
    missed = 0
    repeated = 0
    error = ''
    private origin?: number
    constructor(readonly type: TimerType) {}
    record(tick: number, expectedMs: number) {
        const now = performance.now()
        this.origin ??= now
        const receivedMs = now - this.origin
        const previous = this.samples[this.samples.length - 1]
        const jitterMs = previous ? Math.abs(receivedMs - previous.receivedMs - (expectedMs - previous.expectedMs)) : 0
        if (previous) {
            if (tick <= previous.tick) this.repeated++
            else this.missed += tick - previous.tick - 1
        }
        this.samples.push({ tick, expectedMs, receivedMs, jitterMs })
    }
    summary(live = false) {
        const sorted = this.samples.slice(live ? Math.max(1, this.samples.length - 4096) : 1).map(s => s.jitterMs).sort((a, b) => a - b)
        const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1]
        const last = this.samples[this.samples.length - 1]
        return { count: this.samples.length, missed: this.missed, repeated: this.repeated,
            p50: percentile(.5), p95: percentile(.95), p99: percentile(.99),
            driftMs: last && last.receivedMs - last.expectedMs }
    }
}

const fresh = () => TIMER_TYPE_OPTIONS.map(type => new Series(type))
let series = fresh()
let report = {}
let finish: (() => void) | undefined
const palette = getComputedStyle(document.documentElement)
function chart(id: string) {
    const canvas = el<HTMLCanvasElement>(id)
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.font = '18px system-ui'
    ctx.textAlign = 'center'
    ctx.fillStyle = getComputedStyle(canvas).color
    return ctx
}

function draw(samples: Sample[]) {
    const hist = chart('hist'), trace = chart('trace')
    if (samples.length < 2) {
        for (const ctx of [hist, trace]) ctx.fillText('Waiting for pulses', 320, 138)
        return
    }
    const cool = palette.getPropertyValue('--accent-cool')
    const warm = palette.getPropertyValue('--accent')
    const text = hist.fillStyle
    const limits = [1, 2, 4, 8, 16, 32, Infinity]
    const counts = limits.map(() => 0)
    for (let i = 1; i < samples.length; i++) counts[limits.findIndex(n => samples[i].jitterMs < n)]++
    counts.forEach((count, i) => {
        const ratio = count / (samples.length - 1)
        const x = 56 + 88 * i
        hist.fillStyle = i < 3 ? cool : warm
        hist.fillRect(x - 34, 210 - 166 * ratio, 68, 166 * ratio)
        hist.fillStyle = text
        hist.fillText(Math.round(ratio * 100) + '%', x, 198 - 166 * ratio)
        hist.fillText(i === 6 ? '32+ ms' : '<' + limits[i], x, 242)
    })
    const recent = samples.slice(-32)
    const min = Math.min(...recent.map(s => Math.min(s.expectedMs, s.receivedMs)))
    const max = Math.max(...recent.map(s => Math.max(s.expectedMs, s.receivedMs)))
    const x = (ms: number) => 55 + 530 * (ms - min) / (max - min || 1)
    for (const sample of recent) {
        trace.strokeStyle = palette.getPropertyValue('--accent-cool')
        trace.beginPath()
        trace.moveTo(x(sample.expectedMs), 70)
        trace.lineTo(x(sample.receivedMs), 170)
        trace.stroke()
        trace.fillStyle = cool
        trace.fillRect(x(sample.expectedMs) - 2, 50, 4, 20)
        trace.fillStyle = warm
        trace.fillRect(x(sample.receivedMs) - 2, 170, 4, 20)
    }
    trace.fillStyle = text
    trace.fillText(Math.round(min) + ' ms', 60, 235)
    trace.fillText(Math.round(max) + ' ms', 580, 235)
}

function render() {
    body.replaceChildren()
    for (const item of series) {
        const row = body.insertRow()
        row.insertCell().textContent = item.type
        if (item.type === focus.value) {
            row.className = 'selected'
            draw(stop.disabled ? item.samples : item.samples.slice(-4097))
        }
        if (item.error) {
            const cell = row.insertCell()
            cell.colSpan = 7
            cell.textContent = item.error
        } else {
            const summary = item.summary(!stop.disabled)
            for (const [i, number] of Object.values(summary).entries())
                row.insertCell().textContent = number == null ? '—' : number.toFixed(i < 3 ? 0 : 2)
        }
    }
}
focus.onchange = render
window.addEventListener('colorscheme-change', render)
stop.onclick = () => finish?.()
save.onclick = () => {
    const results = series.map(s => ({ type: s.type, error: s.error, ...s.summary(), samples: s.samples }))
    const url = URL.createObjectURL(new Blob([JSON.stringify({ ...report, results })], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'netronome-' + Date.now() + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

el<HTMLFormElement>('bench').onsubmit = async event => {
    event.preventDefault()
    if (run.disabled) return
    run.disabled = settings.disabled = save.disabled = true
    progress.value = 0
    series = fresh()
    render()
    status.textContent = 'Preparing clocks…'
    const bpm = value('tempo'), ppq = value('resolution'), duration = value('duration'), load = value('load')
    const timers: Timer[] = []
    let context: AudioContext | undefined
    let refresh: number | undefined, stress: number | undefined, deadline: number | undefined
    try {
        context = new AudioContext()
        await context.resume()
        const audioContext = context
        await Promise.all(series.map(async item => {
            try {
                const timer = new Timer({ audioContext, bpm, divisions: ppq, type: item.type, accurate: true, synch: false })
                timers.push(timer)
                await timer.loaded
                if (!timer.timingWorkHandler) throw new Error('Backend unavailable')
                await timer.startTimer(event => item.record(event.intervals, event.expected * 1000))
            } catch (error) { item.error = String(error) }
        }))
        const start = performance.now()
        report = { bpm, ppq, duration, busyMsPer100: load, sampleRate: context.sampleRate, browser: navigator.userAgent }
        stop.disabled = false
        if (load) stress = window.setInterval(() => {
            const until = performance.now() + load
            while (performance.now() < until) { /* deliberate bounded main-thread load */ }
        }, 100)
        refresh = window.setInterval(() => {
            const seconds = (performance.now() - start) / 1000
            status.textContent = seconds.toFixed(1) + ' / ' + duration + ' s'
            progress.value = seconds / duration
            render()
        }, 250)
        await new Promise<void>(resolve => { finish = resolve; deadline = window.setTimeout(resolve, duration * 1000) })
        const elapsedMs = performance.now() - start
        progress.value = elapsedMs / (duration * 1000)
        report = { ...report, elapsedMs }
        for (const item of series) if (!item.samples.length && !item.error) item.error = 'No callbacks'
        status.textContent = (progress.value >= .999 ? 'Complete' : 'Stopped') + ' · ' + (elapsedMs / 1000).toFixed(1) + ' s'
        save.disabled = false
    } catch (error) { status.textContent = String(error) }
    finally {
        clearInterval(refresh)
        clearInterval(stress)
        clearTimeout(deadline)
        finish = undefined
        stop.disabled = true
        await Promise.allSettled(timers.map(timer => timer.unsetTimingWorker()))
        await context?.close()
        run.disabled = settings.disabled = false
        render()
    }
}
render()
