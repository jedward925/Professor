import { api } from './api.ts'

export const IMAGE = /\.(jpe?g|png|heic|heif|webp|gif|tiff?)$/i
export const isImage = (f: File) => f.type.startsWith('image/') || IMAGE.test(f.name)
export async function photo(f: File): Promise<Uint8Array> {
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }) } catch {
    const ext = f.name.match(/\.\w+$/)?.[0].toLowerCase() ?? ''
    bmp = await createImageBitmap(new Blob([new Uint8Array(await api.toJpeg(new Uint8Array(await f.arrayBuffer()), ext))], { type: 'image/jpeg' }), { imageOrientation: 'from-image' })
  }
  const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height)), c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k)), x = c.getContext('2d')!
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close()
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 })).arrayBuffer())
}
