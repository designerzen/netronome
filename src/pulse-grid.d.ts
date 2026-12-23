interface GridOptions { interval: number; ppq?: number; swing?: number }
export class PulseGrid {
    constructor(now: number, options: GridOptions)
    /** Seconds on the engine's clock. startEvery is the spacing of valid join points. */
    static startTime(now: number, options: { startAt?: number; startEvery?: number }): number
    period: number
    count: number
    readonly next: number
    update(now: number, options: GridOptions): void
    drain(now: number, maxAge: number): { intervals: number; scheduled: number }[] | undefined
}
