import { basename, join } from './path';

const { readdir, lstat } = window.require('node:fs/promises');

// Blu-ray support (Gubin edition): opening a disc root or a BDMV folder loads the disc's
// STREAM/*.m2ts files like regular videos. Each .m2ts cuts and exports losslessly to .m2ts
// (ffmpeg's mpegts muxer writes BDAV packets for the .m2ts extension), so no re-encoding
// happens anywhere in the pipeline. MPLS playlists are intentionally not parsed yet.

// Resolves the actual BDMV folder: either the selected folder is BDMV itself, or it is a
// disc root (or any folder) containing a BDMV subfolder. Returns undefined for other folders.
export async function findBdmvDirPath(dirPath: string) {
  if (/^bdmv$/i.test(basename(dirPath))) return dirPath;
  const entries = await readdir(dirPath);
  const bdmvEntry = entries.find((name) => /^bdmv$/i.test(name));
  return bdmvEntry != null ? join(dirPath, bdmvEntry) : undefined;
}

// Returns the STREAM/*.m2ts files of a BDMV folder, largest first (the main movie sorts to
// the front of the file/batch list; menus and short clips land at the end), or undefined
// if the folder has no STREAM folder or no .m2ts files in it.
export async function readBdmvStreams(bdmvPath: string) {
  const entries = await readdir(bdmvPath);
  const streamDirEntry = entries.find((name) => /^stream$/i.test(name));
  if (streamDirEntry != null) {
    const streamDir = join(bdmvPath, streamDirEntry);
    const m2tsEntries = (await readdir(streamDir)).filter((name) => /\.m2ts$/i.test(name));
    const withSizes: { path: string, size: number }[] = [];
    for (const name of m2tsEntries) {
      const path = join(streamDir, name);
      // eslint-disable-next-line no-await-in-loop
      withSizes.push({ path, size: (await lstat(path)).size });
    }
    if (withSizes.length > 0) {
      withSizes.sort((a, b) => b.size - a.size);
      return withSizes.map((file) => file.path);
    }
  }
  return undefined;
}
