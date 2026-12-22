import Timer from '../src/timer'
import { MultiTimerManager, type MultiTimerConfig } from '../src/multi-timer'
import { DEFAULT_TIMER_TYPE, TIMER_TYPE_OPTIONS, getTimerTypeDescription, type TimerType } from '../src/timer-types'
import { chart, showMonitor } from './monitor'
import { icon } from './shell'

export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const manager = new MultiTimerManager()
const colors = ['#ff7848', '#42c7ba', '#9d8aff', '#ffc24c', '#52a5ff', '#ed7ec1']
let sequence = 0
let context: AudioContext | undefined
const tickAudio = document.querySelector<HTMLInputElement>('#new-timer-tick-audio, #global-tick-audio')!
let outputs: MIDIOutput[] = []
let midiSource = ''
let stressFrame = 0

export const engineOptions = (type: TimerType = DEFAULT_TIMER_TYPE) => TIMER_TYPE_OPTIONS.map(option =>
    `<option value="${option}" ${option === type ? 'selected' : ''}>${engineName(option)}</option>`).join('')
export const engineName = (type: TimerType) => getTimerTypeDescription(type).replace(' (SharedArrayBuffer)', '')

export async function ensureAudioContext() {
    context ??= new AudioContext()
    if (context.state === 'suspended') await context.resume()
    return context
}

export function playMetronomeBeep(frequency: number, duration: number, scheduled?: number) {
    if (!context) return
    const time = Math.max(context.currentTime, scheduled ?? 0)
    const source = context.createOscillator()
    const envelope = context.createGain()
    source.connect(envelope).connect(context.destination)
    source.frequency.value = frequency
    envelope.gain.setValueAtTime(.09, time)
    envelope.gain.exponentialRampToValueAtTime(.0001, time + duration / 1000)
    source.start(time)
    source.stop(time + duration / 1000)
}

export function report(error?: unknown) {
    const message = el('error')
    message.hidden = !error
    message.textContent = error instanceof Error ? error.message : String(error ?? '')
}
function midi(code: number) {
    for (const output of outputs) if (output.state === 'connected') output.send([code])
}
function selectMidiSource() {
    const next = outputs.length ? [...runningTimers].find(([, state]) => state.isRunning)?.[0] ?? '' : ''
    if (next === midiSource) return
    if (midiSource) midi(0xfc)
    midiSource = next
    if (next) midi(0xfa)
}
el<HTMLInputElement>('new-timer-midi')?.addEventListener('change', async event => {
    const toggle = event.target as HTMLInputElement
    if (!toggle.checked) {
        if (midiSource) midi(0xfc)
        outputs = []
        midiSource = ''
        return
    }
    try {
        const access = await navigator.requestMIDIAccess()
        if (!toggle.checked) return
        outputs = Array.from(access.outputs.values())
        if (!outputs.length) throw new Error('No MIDI outputs found. Connect a MIDI device and try again.')
        selectMidiSource()
    } catch (error) {
        report(error)
        toggle.checked = false
    }
})
el<HTMLInputElement>('new-timer-cpu-stress')?.addEventListener('change', event => {
    cancelAnimationFrame(stressFrame)
    function load() {
        const until = performance.now() + 6
        while (performance.now() < until) { /* deliberate 6 ms load per frame */ }
        stressFrame = requestAnimationFrame(load)
    }
    if ((event.target as HTMLInputElement).checked) load()
})

interface Runtime {
    timer?: Timer
    isRunning: boolean
    busy: boolean
    accurate: boolean
    ticks: number
}
export const runningTimers = new Map<string, Runtime>()
export const nextName = () => 'Timer ' + (sequence + 1)
export function add(config: Partial<MultiTimerConfig> = {}, accurate = false) {
    const id = manager.addTimer({ name: nextName(), color: colors[sequence++ % colors.length], ...config })
    runningTimers.set(id, { isRunning: false, busy: false, accurate, ticks: 0 })
    return id
}

let render = () => {}
let refresh = () => {}
export function mount(draw: () => void, updateStats: () => void) {
    render = () => { draw(); refresh() }
    refresh = () => {
        updateStats()
        const count = [...runningTimers.values()].filter(state => state.isRunning).length
        showMonitor(count, manager.getAllTimers().flatMap(timer => manager.getData(timer.id)))
        selectMidiSource()
    }
    render()
    // Never rebuild editable controls or force layout inside a timing callback.
    setInterval(() => {
        if ([...runningTimers.values()].some(state => state.isRunning)) refresh()
    }, 150)
}

export function stats(id: string) {
    const data = manager.getData(id)
    const mean = (key: 'lag' | 'drift') =>
        (data.reduce((sum, point) => sum + point[key], 0) * 1000 / (data.length || 1)).toFixed(2)
    const state = runningTimers.get(id)!
    return { lag: mean('lag'), drift: mean('drift'), ticks: state.ticks, status: state.isRunning ? 'Running' : 'Stopped' }
}

export function updateStats(node: Element, id: string) {
    const { lag, drift, ticks, status } = stats(id)
    const values = [lag + 'ms', drift + 'ms', String(ticks), status]
    node.querySelectorAll('.timer-stat-value').forEach((item, index) => { item.textContent = values[index] })
    node.querySelector<HTMLButtonElement>('[data-clear]')!.disabled = ticks === 0
}
export const statFields = `<div class="stats">${['Avg lag', 'Avg drift', 'Ticks', 'Status'].map(label =>
    `<div><small>${label}</small><div class="timer-stat-value"></div></div>`).join('')}</div>`

export async function ensureRuntimeTimer(id: string) {
    const state = runningTimers.get(id)!
    const config = manager.getTimer(id)!
    const audioContext = await ensureAudioContext()
    if (state.timer && state.timer.options.type !== config.workerType) await release(id)
    if (!state.timer) {
        const timer = new Timer({ audioContext, bpm: config.bpm, type: config.workerType, accurate: state.accurate })
        timer.swing = config.swing
        await timer.loaded
        if (!timer.timingWorkHandler) throw new Error('Could not load this timing engine.')
        timer.setCallback(event => {
            const current = manager.getTimer(id)
            if (!current) return
            if (timer.isUsingExternalTrigger && !state.isRunning) {
                state.isRunning = true
                render()
            }
            state.ticks++
            if (id === midiSource) midi(0xf8)
            const beat = event.intervals % timer.ppq === 0
            if (current.metronomeEnabled && beat) playMetronomeBeep(880, 100, event.scheduledContextTimeSeconds)
            if (tickAudio.checked) playMetronomeBeep(1200, 12, event.scheduledContextTimeSeconds)
            if (beat) document.getElementById(id)?.querySelector('.dot')?.animate(
                [{ transform: 'scale(1.7)' }, { transform: 'scale(1)' }], 150)
            const { timePassed, elapsed, expected, drift, lag } = event
            const point = { id, lag, timePassed, expected, elapsed, drift, interval: timer.period, timestamp: Date.now() }
            manager.addData(point)
            chart.addData({ ...point, color: current.color })
        })
        state.timer = timer
    }
    return state.timer
}

export async function release(id: string) {
    const state = runningTimers.get(id)!
    await state.timer?.unsetTimingWorker()
    state.timer = undefined
}
export async function toggle(id: string, play: boolean) {
    const state = runningTimers.get(id)
    if (!state || state.busy || state.isRunning === play) return
    state.busy = true
    render()
    report()
    try {
        if (play) {
            const timer = await ensureRuntimeTimer(id)
            await timer.startTimer()
            const startTime = Date.now()
            manager.updateTimerConfig(id, { startTime, epoch: new Date(startTime).toISOString() })
        } else {
            await state.timer?.stopTimer()
        }
        state.isRunning = play
    } catch (error) {
        report(error)
    } finally {
        state.busy = false
        render()
    }
}
export function clear(id: string) {
    runningTimers.get(id)!.ticks = 0
    manager.clearTimer(id)
    chart.clearTimer(id)
    refresh()
}
export async function remove(id: string) {
    await release(id)
    chart.clearTimer(id)
    manager.removeTimer(id)
    runningTimers.delete(id)
    render()
}

export function bindConfig(root: HTMLElement, id: string) {
    const config = manager.getTimer(id)!
    const state = runningTimers.get(id)!
    const tempo = root.querySelector<HTMLInputElement>('[data-tempo]')!
    const engine = root.querySelector<HTMLSelectElement>('[data-engine]')!
    tempo.value = String(config.bpm)
    tempo.onchange = () => {
        if (!tempo.checkValidity()) { tempo.value = String(manager.getTimer(id)!.bpm); return }
        const bpm = tempo.valueAsNumber
        manager.updateTimerConfig(id, { bpm })
        if (state.timer) state.timer.BPM = bpm
        refresh()
    }
    engine.innerHTML = engineOptions(config.workerType)
    engine.disabled = state.isRunning || state.busy
    engine.onchange = () => {
        manager.updateTimerConfig(id, { workerType: engine.value as TimerType })
        clear(id)
        render()
    }
    root.querySelector<HTMLButtonElement>('[data-clear]')!.onclick = () => clear(id)
    const start = root.querySelector<HTMLButtonElement>('[data-start]')!
    const stop = root.querySelector<HTMLButtonElement>('[data-stop]')!
    start.disabled = state.isRunning || state.busy
    stop.disabled = !state.isRunning || state.busy
    start.innerHTML = icon('play') + 'Start'
    stop.innerHTML = icon('stop') + 'Stop'
    start.onclick = () => toggle(id, true)
    stop.onclick = () => toggle(id, false)
}
