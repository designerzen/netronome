const loaded = new WeakMap<BaseAudioContext, Map<string, Promise<void>>>()

/**
 * Add a worklet module once per context. WebKit runs a repeated module again,
 * which fails because its processor name is already registered.
 */
export const loadModule = (context: BaseAudioContext, url: string): Promise<void> => {
	let modules = loaded.get(context)
	if (!modules) {
		modules = new Map()
		loaded.set(context, modules)
	}
	let module = modules.get(url)
	if (!module) {
		module = context.audioWorklet.addModule(url)
		modules.set(url, module)
		// Let a later timer retry a failed load.
		module.catch(() => modules.delete(url))
	}
	return module
}
