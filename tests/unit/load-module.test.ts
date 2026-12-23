import { expect, it, vi } from 'vitest'
import { loadModule } from '../../src/worklets/load-module'

it('adds a module once per context and retries after a failure', async () => {
    const addModule = vi.fn().mockResolvedValue(undefined)
    const context = { audioWorklet: { addModule } } as unknown as AudioContext
    await Promise.all([loadModule(context, 'a'), loadModule(context, 'a')])
    await loadModule(context, 'a')
    expect(addModule).toHaveBeenCalledTimes(1)

    addModule.mockRejectedValueOnce(new Error('offline'))
    await expect(loadModule(context, 'b')).rejects.toThrow('offline')
    await loadModule(context, 'b')
    expect(addModule).toHaveBeenCalledTimes(3)
})
