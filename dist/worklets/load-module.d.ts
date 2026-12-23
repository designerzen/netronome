/**
 * Add a worklet module once per context. WebKit runs a repeated module again,
 * which fails because its processor name is already registered.
 */
export declare const loadModule: (context: BaseAudioContext, url: string) => Promise<void>;
//# sourceMappingURL=load-module.d.ts.map