import type { TimerType } from '../src/timer-types'
import { icon } from './shell'
import { previewTempo } from './monitor'
import { add, bindConfig, el, engineName, engineOptions, manager, mount, nextName, remove,
    runningTimers, statFields, toggle, updateStats } from './timers'
import { disconnectSyncController, pairedId, updateSyncTimerOptions } from './sync'

const form = el<HTMLFormElement>('composer')
const bpm = el<HTMLInputElement>('new-timer-bpm')
const slider = el<HTMLInputElement>('new-timer-bpm-slider')
const swing = el<HTMLInputElement>('new-timer-swing')
const name = el<HTMLInputElement>('new-timer-name')
const engine = el<HTMLSelectElement>('new-timer-worker')
const list = el('timers-list')
const details = el('timer-details-panel')
const all = el<HTMLButtonElement>('start-all')
let selected = ''
engine.innerHTML = engineOptions()

function fill(input: HTMLInputElement) {
    const fraction = (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min))
    input.style.setProperty('--fill', fraction * 100 + '%')
}
function preview() {
    fill(slider)
    fill(swing)
    el('new-timer-swing-value').textContent = Math.round(swing.valueAsNumber * 100) + '%'
    previewTempo(slider.valueAsNumber)
}
function setTempo(value: number) {
    slider.value = String(value)
    bpm.value = slider.value
    preview()
}
bpm.oninput = () => {
    if (bpm.validity.valid) {
        slider.value = bpm.value
        preview()
    }
}
bpm.onchange = () => setTempo(bpm.valueAsNumber || 120)
slider.oninput = () => setTempo(slider.valueAsNumber)
swing.oninput = preview
el('slower').onclick = () => setTempo(slider.valueAsNumber - 1)
el('faster').onclick = () => setTempo(slider.valueAsNumber + 1)
const taps: number[] = []
el('tap').onclick = () => {
    const now = performance.now()
    if (now - taps[taps.length - 1] > 3000) taps.length = 0
    taps.push(now)
    if (taps.length > 6) taps.shift()
    if (taps.length > 1) setTempo(Math.round(60000 * (taps.length - 1) / (now - taps[0])))
}
function create(play: boolean) {
    if (!form.reportValidity()) return
    const id = add({ name: name.value.trim() || nextName(), bpm: bpm.valueAsNumber,
        swing: swing.valueAsNumber, workerType: engine.value as TimerType,
        metronomeEnabled: el<HTMLInputElement>('new-timer-metronome').checked },
        el<HTMLInputElement>('new-timer-accurate').checked)
    name.value = ''
    name.placeholder = nextName()
    selected = ''
    render()
    if (play) void toggle(id, true)
    if (matchMedia('(max-width: 760px)').matches) el(id).scrollIntoView({ block: 'center' })
}
form.onsubmit = event => { event.preventDefault(); create(false) }

function render() {
    updateSyncTimerOptions()
    const timers = manager.getAllTimers()
    list.replaceChildren()
    el('timer-count').textContent = String(timers.length)
    const local = timers.filter(t => t.id !== pairedId())
    const play = local.some(t => !runningTimers.get(t.id)!.isRunning)
    all.hidden = local.length < 2
    all.textContent = play ? 'Start all' : 'Stop all'
    all.onclick = () => { for (const t of local) void toggle(t.id, play) }
    if (!timers.length) {
        list.innerHTML = `<div class="empty">
            <div><strong>No timers yet</strong><p>Create a timer or start with the current settings.</p></div>
            <button type="button" class="strong" id="quick-start">${icon('play')}Start now</button></div>`
        el('quick-start').onclick = () => create(true)
    }
    for (const { id, color, name, workerType } of timers) {
        const state = runningTimers.get(id)!
        const paired = pairedId() === id
        const row = document.createElement('article')
        row.className = 'timer-item'
        row.id = id
        row.dataset.timerId = id
        row.innerHTML = `
            <button class="timer-info" aria-expanded="${id === selected}" aria-controls="timer-details-panel">
                <i class="dot" style="background:${color}"></i>
                <span><strong class="timer-name"></strong><small class="timer-status"></small></span>
            </button>
            <span class="timer-type-badge">${engineName(workerType)}</span>
            <button class="timer-toggle strong"></button>
            <button class="timer-remove quiet" title="Remove timer">${icon('bin')}</button>`
        row.querySelector('.timer-name')!.textContent = name
        const toggleBtn = row.querySelector<HTMLButtonElement>('.timer-toggle')!
        toggleBtn.disabled = state.busy
        toggleBtn.innerHTML = paired ? 'Sync' : state.isRunning ? icon('stop') + 'Stop' : icon('play') + 'Start'
        toggleBtn.onclick = () => paired ? el('open-sync').click() : toggle(id, !state.isRunning)
        const drop = row.querySelector<HTMLButtonElement>('.timer-remove')!
        drop.disabled = state.busy
        drop.setAttribute('aria-label', 'Remove ' + name)
        drop.onclick = async () => {
            if (selected === id) selected = ''
            if (paired) await disconnectSyncController()
            await remove(id)
        }
        row.onclick = event => {
            if ((event.target as Element).closest('.timer-toggle, .timer-remove')) return
            selected = id === selected ? '' : id
            render()
            el(id).querySelector<HTMLButtonElement>('.timer-info')!.focus({ preventScroll: true })
        }
        list.append(row)
    }
    details.hidden = !selected
    if (selected) renderDetails(selected)
    refresh()
}
function renderDetails(id: string) {
    const config = manager.getTimer(id)!
    const paired = id === pairedId()
    details.innerHTML = `
        <div class="row"><h3>Timer settings</h3><button class="small" id="close-details">Done</button></div>
        <div class="config">
            <label>Name<input class="timer-name-input" maxlength="64"></label>
            <label>Tempo (BPM)<input class="timer-bpm-input" data-tempo type="number" min="20" max="300" required></label>
            <label>Timing engine<select class="timer-worker-type-select" data-engine></select></label>
            <label>Swing <output></output><input class="timer-swing-input" type="range" min="0" max="1" step=".01"></label>
        </div>
        <label><input class="timer-metronome-toggle" type="checkbox">Metronome sound</label>
        ${statFields}
        ${config.epoch ? `<small>Started <time datetime="${config.epoch}">${config.epoch}</time></small>` : ''}
        <div class="actions">
            <button class="timer-detail-start strong" data-start></button>
            <button class="timer-detail-stop" data-stop></button>
            <button class="timer-detail-clear" data-clear>Clear data</button>
        </div>`
    bindConfig(details, id)
    if (paired) details.querySelectorAll<HTMLButtonElement>('[data-start],[data-stop],[data-engine]').forEach(b => b.disabled = true)
    el('close-details').onclick = () => { selected = ''; render() }
    const input = details.querySelector<HTMLInputElement>('.timer-name-input')!
    input.value = config.name
    input.onchange = () => {
        input.value = input.value.trim() || config.name
        manager.updateTimerConfig(id, { name: input.value })
        el(id).querySelector('.timer-name')!.textContent = input.value
        updateSyncTimerOptions()
    }
    const sound = details.querySelector<HTMLInputElement>('.timer-metronome-toggle')!
    sound.checked = !!config.metronomeEnabled
    sound.onchange = () => manager.updateTimerConfig(id, { metronomeEnabled: sound.checked })
    const ratio = details.querySelector<HTMLInputElement>('.timer-swing-input')!
    ratio.value = String(config.swing)
    const updateSwing = () => { fill(ratio); details.querySelector('output')!.textContent = Math.round(ratio.valueAsNumber * 100) + '%' }
    updateSwing()
    ratio.oninput = () => {
        updateSwing()
        manager.updateTimerConfig(id, { swing: ratio.valueAsNumber })
        const timer = runningTimers.get(id)?.timer
        if (timer) timer.swing = ratio.valueAsNumber
    }
}
function refresh() {
    for (const { id, bpm } of manager.getAllTimers()) {
        const state = runningTimers.get(id)!
        el(id).querySelector('.timer-status')!.textContent =
            bpm + ' BPM · ' + (state.isRunning ? 'Running' : 'Stopped') + (state.ticks ? ' · ' + state.ticks + ' ticks' : '')
    }
    if (selected) updateStats(details, selected)
}
window.addEventListener('pairing-change', render)
mount(render, refresh)
preview()
