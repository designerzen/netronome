declare module 'qrcode' {
    const QRCode: {
        toCanvas(canvas: HTMLCanvasElement, value: string, options: {
            width: number; margin: number; errorCorrectionLevel: string
        }): Promise<void>
    }
    export default QRCode
}
