export const inputClass =
  'w-full border border-white/40 bg-black px-4 py-3 text-base text-white placeholder-white/40 focus:border-white focus:outline-none transition-colors';
export const labelClass = 'mb-1.5 block text-[11px] font-semibold uppercase tracking-widest text-white/60';

const MAX_IMAGE_SIDE = 1600;

// Resize big images in the browser so uploads stay under the function body limit
export async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const toBlob = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  // Safari can't encode WebP and silently returns PNG; use JPEG there
  const webp = await toBlob('image/webp');
  if (webp?.type === 'image/webp') return webp;
  return (await toBlob('image/jpeg')) ?? file;
}
