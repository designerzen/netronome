interface GridOptions { interval: number; ppq?: number; swing?: number }
export class PulseGrid {
    constructor(now: number, options: GridOptions)
    period: number
    count: number
    readonly next: number
    update(now: number, options: GridOptions): void
    drain(now: number, maxAge: number): { intervals: number; scheduled: number }[] | undefined
}
