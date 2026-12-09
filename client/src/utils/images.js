/**
 * Client-side image preparation for profile photos and library logos.
 * The server re-checks everything (type, real image content, 2 MB limit) and re-encodes the image;
 * shrinking here just keeps uploads small and fast on mobile data.
 */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // server limit
const MAX_SOURCE_BYTES = 15 * 1024 * 1024; // larger phone photos are refused before decoding
const MAX_SIDE = 1024;

/** Returns an error message, or '' when the file can be used. */
export function imageFileProblem(file) {
  if (!file) return 'Choose an image';
  if (!IMAGE_TYPES.includes(file.type)) return 'Choose a JPG, PNG or WEBP image';
  if (file.size > MAX_SOURCE_BYTES) return 'This image is too large. Choose one under 15 MB.';
  return '';
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* fall back to <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Shrinks large images to at most 1024 px on the longest side (WebP when the browser can encode it).
 * Small images are returned unchanged. Throws an Error with a user-facing message on failure.
 */
export async function prepareImage(file, { keepTransparency = false } = {}) {
  const problem = imageFileProblem(file);
  if (problem) throw new Error(problem);
  let image;
  try {
    image = await decode(file);
  } catch {
    throw new Error('This file could not be read as an image');
  }
  const width = image.width;
  const height = image.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  if (scale === 1 && file.size <= MAX_IMAGE_BYTES / 2) {
    image.close?.();
    return file;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close?.();

  let blob = await toBlob(canvas, 'image/webp', 0.85);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, keepTransparency ? 'image/png' : 'image/jpeg', 0.85);
  if (!blob) throw new Error('This image could not be processed');
  if (blob.size > MAX_IMAGE_BYTES) throw new Error('This image is still larger than 2 MB after resizing. Choose a smaller one.');
  const ext = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' }[blob.type];
  const base = (file.name || 'image').replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 40) || 'image';
  return new File([blob], `${base}.${ext}`, { type: blob.type, lastModified: Date.now() });
}
