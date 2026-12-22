import { MultiTimerChart } from '../src/multi-timer-chart'
import { icon } from './shell'

const panel = document.getElementById('monitor')!
panel.innerHTML = `
    <div class="row"><h2>${icon('pulse')}Timing monitor</h2><span id="monitor-mode"></span></div>
    <div class="plot">
        <canvas id="multi-timer-chart" aria-label="Timing error and jitter in milliseconds"></canvas>
        <canvas id="preview" aria-label="Two seconds of the selected tempo"></canvas>
    </div>
    <div id="metrics"></div>`
const preview = document.querySelector<HTMLCanvasElement>('#preview')!
const canvas = document.getElementById('multi-timer-chart')!
const mode = document.getElementById('monitor-mode')!
const metrics = document.getElementById('metrics')!
const chart = new MultiTimerChart(canvas.id)
let tempo = 120

// The preview marks quarter notes. Swing affects the subdivisions between them.
function drawPreview() {
    if (preview.hidden) return
    const width = preview.clientWidth
    const height = preview.clientHeight
    const dpr = devicePixelRatio || 1
    preview.width = width * dpr
    preview.height = height * dpr
    const ctx = preview.getContext('2d')!
    ctx.scale(dpr, dpr)
    const mid = (height - 24) / 2
    const span = width - 36
    ctx.font = '11px ui-monospace, monospace'
    ctx.textAlign = 'center'
    for (let i = 0; i <= 16; i++) {
        const x = 18 + span * i / 16
        ctx.fillStyle = i % 4 ? '#ffffff0d' : '#ffffff22'
        ctx.fillRect(x, 0, 1, height - 24)
        if (!(i % 4)) {
            ctx.fillStyle = '#a1abb9'
            ctx.fillText((i / 8).toFixed(1) + 's', x, height - 3)
        }
    }
    ctx.fillStyle = '#ffffff10'
    for (let i = 1; i < 6; i++) ctx.fillRect(0, i * mid / 3, width, 1)
    const spacing = span * 30 / tempo
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    for (let x = 0; x < width; x += 3.5) {
        const t = (x - 18) / spacing
        const part = t - 2 * Math.floor(t / 2)
        const distance = Math.min(part, 2 - part) * spacing
        const offbeat = Math.abs(part - 1) * spacing
        const envelope = Math.max(Math.exp(-distance / 12), .47 * Math.exp(-offbeat / 9))
        const amp = 1.4 + mid * .95 * envelope * (.77 + .23 * Math.cos(distance * .6))
        ctx.strokeStyle = offbeat < distance ? '#ffae79' : '#ff7546'
        ctx.beginPath()
        ctx.moveTo(x, mid - amp)
        ctx.lineTo(x, mid + amp)
        ctx.stroke()
    }
}

function readings(items: [string, string, string][]) {
    metrics.innerHTML = items.map(([name, value, unit]) =>
        `<div><span>${name}</span><strong>${value}</strong> <small>${unit}</small></div>`).join('')
}

export function previewTempo(bpm: number) {
    tempo = bpm
    if (preview.hidden) return
    canvas.style.visibility = 'hidden'
    mode.textContent = 'Tempo preview'
    mode.classList.remove('live')
    readings([['Tempo', String(bpm), 'BPM'], ['Beat interval', (60000 / bpm).toFixed(1), 'ms'],
        ['Tick interval', (2500 / bpm).toFixed(2), 'ms']])
    drawPreview()
}
new ResizeObserver(drawPreview).observe(panel)
previewTempo(120)

export function showMonitor(count: number, data: { lag: number; drift: number }[]) {
    if (!data.length) {
        preview.hidden = false
        previewTempo(tempo)
        return
    }
    preview.hidden = true
    canvas.style.visibility = 'visible'
    mode.textContent = count ? 'Live' : 'Stopped'
    mode.classList.toggle('live', count > 0)
    const mean = (key: 'lag' | 'drift') => (1000 * data.reduce((sum, d) => sum + Math.abs(d[key]), 0) / data.length).toFixed(2)
    readings([['Running', String(count), count === 1 ? 'timer' : 'timers'], ['Mean error', mean('lag'), 'ms'], ['Mean drift', mean('drift'), 'ms']])
}
export { chart }
