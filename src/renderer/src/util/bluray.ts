import { basename, join } from './path';

const { readdir, lstat, readFile } = window.require('node:fs/promises');

// Blu-ray support (Gubin edition): opening a disc root or a BDMV folder loads the disc's
// STREAM/*.m2ts files like regular videos. Each .m2ts cuts and exports losslessly to .m2ts
// (ffmpeg's mpegts muxer writes BDAV packets for the .m2ts extension), so no re-encoding
// happens anywhere in the pipeline. Camcorder AVCHD folders use the same BDMV structure but
// with .mts stream files (and .mpl playlists), so those are accepted here as well.

// Resolves the actual BDMV folder: either the selected folder is BDMV itself, or it is a
// disc root (or any folder) containing a BDMV subfolder. Returns undefined for other folders.
export async function findBdmvDirPath(dirPath: string) {
  if (/^bdmv$/i.test(basename(dirPath))) return dirPath;
  const entries = await readdir(dirPath);
  const bdmvEntry = entries.find((name) => /^bdmv$/i.test(name));
  return bdmvEntry != null ? join(dirPath, bdmvEntry) : undefined;
}

const streamExt = /\.(m2ts|mts)$/i;

// Returns the STREAM/*.m2ts and *.mts files of a BDMV folder, largest first (the main movie
// sorts to the front of the file/batch list; menus and short clips land at the end), or
// undefined if the folder has no STREAM folder or no stream files in it.
export async function readBdmvStreams(bdmvPath: string) {
  const entries = await readdir(bdmvPath);
  const streamDirEntry = entries.find((name) => /^stream$/i.test(name));
  if (streamDirEntry != null) {
    const streamDir = join(bdmvPath, streamDirEntry);
    const m2tsEntries = (await readdir(streamDir)).filter((name) => streamExt.test(name));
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

// Minimal, spec-based Movie PlayList parser (layout per libbluray's mpls_parse.c):
// header has "MPLS" magic and the PlayList start address at offset 8; the PlayList block
// holds list_count (u16) and PlayItems, each `len (u16) + clip_id (5 ascii digits) +
// codec_id ("M2TS"/"FMTS") + ...`. Returns the referenced clip ids ("00001") in playback
// order (duplicates removed), or undefined when the file is not a parsable playlist.
export function parseMplsItems(buf: Uint8Array): string[] | undefined {
  if (buf.length < 12 || buf[0] !== 0x4d || buf[1] !== 0x50 || buf[2] !== 0x4c || buf[3] !== 0x53) return undefined; // "MPLS"
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const listPos = dv.getUint32(8);
  if (!(listPos > 0 && listPos + 10 <= buf.length)) return undefined;
  const listCount = dv.getUint16(listPos + 6);
  if (!(listCount >= 1 && listCount <= 9999)) return undefined;
  const items: string[] = [];
  let pos = listPos + 10; // 4 length + 2 reserved + 2 list_count + 2 sub_count
  for (let i = 0; i < listCount; i += 1) {
    if (pos + 2 > buf.length) return undefined;
    const len = dv.getUint16(pos);
    if (len < 18 || pos + 2 + len > buf.length) return undefined;
    const clipId = String.fromCharCode(...buf.slice(pos + 2, pos + 7));
    const codecId = String.fromCharCode(...buf.slice(pos + 7, pos + 11));
    if (!/^\d{5}$/.test(clipId) || !(codecId === 'M2TS' || codecId === 'FMTS')) return undefined;
    if (!items.includes(clipId)) items.push(clipId);
    pos += 2 + len;
  }
  return items;
}

// Reads BDMV/PLAYLIST/*.mpls (Blu-ray) and *.mpl (AVCHD camcorders) and returns the stream
// file paths of the "longest" playlist (the one referencing the most bytes of actual stream
// files) in playback order, or undefined when no playlist can be resolved. This gives the
// main movie with its parts in the correct order, while menus and extras stay out of the way.
export async function findBestPlaylistStreams(bdmvPath: string) {
  const entries = await readdir(bdmvPath);
  const playlistDirEntry = entries.find((name) => /^playlist$/i.test(name));
  const streamDirEntry = entries.find((name) => /^stream$/i.test(name));
  if (playlistDirEntry == null || streamDirEntry == null) return undefined;
  const streamDir = join(bdmvPath, streamDirEntry);
  const streamNames = (await readdir(streamDir)).filter((name) => streamExt.test(name));
  if (streamNames.length === 0) return undefined;
  const streamNameByClip = new Map(streamNames.map((name) => [name.slice(0, 5).toLowerCase(), name]));

  let best: { paths: string[], totalSize: number } | undefined;
  const playlistNames = (await readdir(join(bdmvPath, playlistDirEntry))).filter((name) => /\.(mpls?)$/i.test(name));
  for (const name of playlistNames) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const items = parseMplsItems(new Uint8Array(await readFile(join(bdmvPath, playlistDirEntry, name))));
      if (items == null) continue;
      // skip playlists that reference clips missing from STREAM (incomplete rips)
      const names = items.map((clip) => streamNameByClip.get(clip));
      // eslint-disable-next-line no-continue
      if (names.some((n) => n == null)) continue;
      const paths = names.map((n) => join(streamDir, n!));
      const sizes: number[] = [];
      for (const path of paths) {
        // eslint-disable-next-line no-await-in-loop
        sizes.push((await lstat(path)).size);
      }
      const totalSize = sizes.reduce((acc, size) => acc + size, 0);
      if (best == null || totalSize > best.totalSize) best = { paths, totalSize };
    } catch { /* unreadable playlist, skip */ }
  }
  return best?.paths;
}
