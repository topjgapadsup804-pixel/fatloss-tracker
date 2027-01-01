/** 縮圖並重新編碼成 JPEG。經過 canvas 重繪後，拍攝地點等 EXIF 資訊不會保留。 */
export async function shrinkPhoto(file: Blob, maxEdge = 1200, quality = 0.8): Promise<ArrayBuffer> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('無法讀取這張照片，請換一張試試。'))
      img.src = url
    })
    const k = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('無法處理照片，請關閉 app 後重試。')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality))
    canvas.width = canvas.height = 0
    if (!blob) throw new Error('無法處理照片，請關閉 app 後重試。')
    return await blob.arrayBuffer()
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
