declare module 'qrcode' {
    export default {
        toCanvas(canvas: HTMLCanvasElement, value: string, options: {
            width: number; margin: number; errorCorrectionLevel: string
        }): Promise<void>
    }
}
