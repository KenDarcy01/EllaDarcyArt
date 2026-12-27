export const MAX_PHOTOS = 5;
const MAX_BYTES = 1_000_000; // must match firestore.rules
const ATTEMPTS = [
  [2000, 0.85],
  [2000, 0.72],
  [1600, 0.75],
  [1280, 0.7],
  [1024, 0.6],
];

// Shrinks a photo to fit in one Firestore document. Redrawing it also strips
// hidden details such as the location where it was taken.
export async function preparePhoto(file) {
  const image = await decode(file);
  for (const [longestSide, quality] of ATTEMPTS) {
    const blob = await draw(image, longestSide, quality);
    if (blob && blob.size <= MAX_BYTES) return new Uint8Array(await blob.arrayBuffer());
  }
  throw new Error(`Could not shrink ${file.name}`);
}

export async function decode(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function draw(image, longestSide, quality) {
  const scale = Math.min(1, longestSide / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // transparent PNGs would otherwise turn black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}
