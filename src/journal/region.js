// Where the Journal's quest list sits on screen, and how to prepare it for OCR.
//
// Like the BACK button (src/vision/screen.js), the Journal UI scales with the frame
// height and is anchored to the left edge. At 1440 px high the "Active Quests" heading
// starts near (103, 170) and the list runs down to just above the BACK button.
import sharp from 'sharp';

const LIST_1440 = { x0: 80, y0: 140, x1: 720, y1: 1320 };
// OCR reads this small, letter-spaced serif best at about twice its 1440p size.
const OCR_HEIGHT = 2880;

export function listBox(width, height) {
  const k = height / 1440;
  const x0 = Math.round(LIST_1440.x0 * k), y0 = Math.round(LIST_1440.y0 * k);
  const x1 = Math.min(width, Math.round(LIST_1440.x1 * k)), y1 = Math.min(height, Math.round(LIST_1440.y1 * k));
  return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
}

// input: anything sharp reads (file path, encoded buffer) or { data, width, height } RGBA.
// Returns a PNG of the list area: upscaled, grey, inverted to dark text on light.
export async function listImage(input) {
  const img = input?.data ? sharp(input.data, { raw: { width: input.width, height: input.height, channels: 4 } }) : sharp(input);
  const { width, height } = input?.data ? input : await img.metadata();
  const box = listBox(width, height);
  const scale = OCR_HEIGHT / height;
  return img
    .extract(box)
    .resize(Math.round(box.width * scale), Math.round(box.height * scale), { kernel: 'lanczos3' })
    .greyscale()
    .negate({ alpha: false })
    .normalise()
    .png()
    .toBuffer();
}
