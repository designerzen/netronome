import type { TimerOptions, TimerSyncOptions } from "./timer-interfaces"
import { DEFAULT_TIMER_TYPE } from "./timer-types"

// Re-export for backward compatibility
export type { TimerOptions }

/** Applied when a timer asks for sync without saying how. */
export const DEFAULT_SYNC_OPTIONS: TimerSyncOptions = {
    mode: 'local-grid',
    join: 'next-bar',
    beatsPerBar: 4
}

export const DEFAULT_TIMER_OPTIONS: TimerOptions = {
    
    bars: 16,
    
    // keep this at 24 to match MIDI1.0 spec
    // where there are 24 ticks per quarternote (one beat)
    divisions: 24,

    bpm: 90,

    contexts: null,

    type: DEFAULT_TIMER_TYPE,

    callback: null,

    // Catching up is an audible jump against sound that is already playing.
    accurate: false,

    // Joining a shared grid delays the first tick, so timers opt in.
    sync: { ...DEFAULT_SYNC_OPTIONS, mode: 'off' },
    synch: false
}
