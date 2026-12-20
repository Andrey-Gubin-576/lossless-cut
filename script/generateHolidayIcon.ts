// Generates the festive (New Year season) Windows icon: the regular clapperboard icon wearing
// the Santa hat from VLC's festive icon (share/icons/256x256/vlc-xmas.png, GPL-2.0+). The main
// process applies it to the window/taskbar only between Dec 15 and Jan 14 (see isHolidaySeason
// in main/index.ts); the Gubin start-screen photo wears the same hat (NoFileLoaded.tsx).
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';

const srcIcon = 'src/renderer/src/icon.svg';
const srcHat = 'src/renderer/src/santa-hat.png';

const renderPng = async (width: number, height: number) => {
  // compose at high resolution first (sharp applies composite after resize in one pipeline,
  // so this must be a separate step), then scale down (fit: contain keeps the whole circle visible)
  const base = await sharp(srcIcon).resize(512, 512).png().toBuffer();
  const hat = await sharp(srcHat).resize(215).png().toBuffer();
  const composed = await sharp(base)
    .composite([{ input: hat, left: 245, top: 0 }])
    .png()
    .toBuffer();
  return sharp(composed)
    .resize(width, height, {
      fit: sharp.fit.contain,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .toBuffer();
};

const renderSquarePngs = (sizes: number[]) => Promise.all(sizes.map(async (size) => ({ size, data: await renderPng(size, size) })));

// https://en.wikipedia.org/wiki/ICO_(file_format)
// PNG-compressed entries require Windows Vista or newer
function makeIco(pngs: { size: number, data: Buffer }[]) {
  const fileHeaderSize = 6;
  const dirEntrySize = 16;

  const fileHeader = Buffer.alloc(fileHeaderSize);
  fileHeader.writeUInt16LE(0, 0); // reserved
  fileHeader.writeUInt16LE(1, 2); // image type (1 = icon)
  fileHeader.writeUInt16LE(pngs.length, 4);

  let imageOffset = fileHeaderSize + dirEntrySize * pngs.length;
  const dirEntries = pngs.map(({ size, data }) => {
    const entry = Buffer.alloc(dirEntrySize);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width (0 means 256 or more)
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height
    entry.writeUInt8(0, 2); // number of palette colors
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(imageOffset, 12);
    imageOffset += data.length;
    return entry;
  });

  return Buffer.concat([fileHeader, ...dirEntries, ...pngs.map(({ data }) => data)]);
}

// Windows ICO (same sizes as the regular icon):
await writeFile('icon-build/holiday.ico', makeIco(await renderSquarePngs([16, 24, 32, 40, 48, 64, 96, 128, 256, 512])));

// Preview image (not shipped):
await writeFile('icon-build/holiday-preview.png', await renderPng(256, 256));
