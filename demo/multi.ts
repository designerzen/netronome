import { previewTempo } from './monitor'
import { icon } from './shell'
import { add, bindConfig, clear, el, engineName, manager, mount, remove, runningTimers, stats, statFields, toggle, updateStats } from './timers'

const list = el('timers-container')
const table = el<HTMLTableSectionElement>('stats-table')
const start = el<HTMLButtonElement>('start-all')
const stop = el<HTMLButtonElement>('stop-all')
const reset = el<HTMLButtonElement>('reset-all')

function render() {
    list.replaceChildren()
    table.replaceChildren()
    const timers = manager.getAllTimers()
    const states = [...runningTimers.values()]
    start.disabled = !states.some(s => !s.isRunning && !s.busy)
    stop.disabled = !states.some(s => s.isRunning && !s.busy)
    reset.disabled = !states.length || states.some(s => s.busy)
    if (!timers.length) {
        list.innerHTML = '<p class="empty">Add a timer to compare timing engines.</p>'
        return
    }
    for (const { id, name, color, workerType } of timers) {
        const card = document.createElement('article')
        card.id = id
        card.className = 'panel timer-card'
        card.innerHTML = `
            <div class="row"><h2><i class="dot" style="background:${color}"></i>${name}</h2>
                <button class="timer-remove quiet" aria-label="Remove ${name}">${icon('bin')}</button></div>
            <div class="config">
                <label>Tempo (BPM)<input class="timer-bpm" data-tempo type="number" min="20" max="300" required></label>
                <label>Timing engine<select class="timer-worker-type" data-engine></select></label>
            </div>
            ${statFields}
            <div class="actions">
                <button class="timer-start strong" data-start></button>
                <button class="timer-stop" data-stop></button>
                <button class="timer-clear" data-clear>Clear data</button>
            </div>`
        const drop = card.querySelector<HTMLButtonElement>('.timer-remove')!
        drop.disabled = runningTimers.get(id)!.busy
        drop.onclick = () => remove(id)
        bindConfig(card, id)
        list.append(card)
        const row = table.insertRow()
        row.insertCell().textContent = name + ' · ' + engineName(workerType)
        for (let i = 0; i < 5; i++) row.insertCell()
    }
}
function refresh() {
    previewTempo(manager.getAllTimers()[0]?.bpm ?? 120)
    manager.getAllTimers().forEach(({ id, bpm }, index) => {
        updateStats(el(id), id)
        const { status, lag, drift, ticks } = stats(id)
        const row = table.rows[index]
        ;[status, bpm, lag, drift, ticks].forEach((v, i) => { row.cells[i + 1].textContent = String(v) })
    })
}
const all = (play: boolean) => Promise.all([...runningTimers.keys()].map(id => toggle(id, play)))
start.onclick = () => all(true)
stop.onclick = () => all(false)
reset.onclick = async () => {
    await all(false)
    for (const [id, state] of runningTimers) {
        state.timer?.resetTimer()
        clear(id)
    }
}
el('add-timer').onclick = () => { add(); render(); refresh() }
add()
add({ bpm: 90 })
mount(render, refresh)
