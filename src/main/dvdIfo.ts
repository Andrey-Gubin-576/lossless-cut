import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { DvdPgcInfo, DvdScanResult, DvdTitleSetInfo } from '../common/dvd.js';
import { parseVtsIfo } from '../common/dvd.js';

// DVD-Video: scan a folder for a VIDEO_TS structure and parse its IFO title sets.
// The pure IFO parsing lives in ../common/dvd.ts (shared with the renderer).

const pad2 = (n: number) => String(n).padStart(2, '0');

async function listVobParts(dir: string, vtsNum: string) {
  const entries = await readdir(dir);
  const re = new RegExp(`^VTS_${vtsNum}_(\\d+)\\.VOB$`, 'i');
  const parts = entries
    .map((name) => {
      const m = re.exec(name);
      return m == null ? undefined : { num: Number(m[1]!), name };
    })
    .filter((p) => p != null && p.num >= 1)
    .sort((a, b) => a!.num - b!.num)
    .map((p) => join(dir, p!.name));
  return parts;
}

export async function scanDvdFolder(dir: string): Promise<DvdScanResult> {
  let videoDir = dir;
  {
    const entries = await readdir(dir);
    const videoTs = entries.find((name) => name.toLowerCase() === 'video_ts');
    if (videoTs != null) videoDir = join(dir, videoTs);
  }

  const entries = await readdir(videoDir);
  const ifoEntries = entries
    .map((name) => {
      const m = /^VTS_(\d+)_0\.IFO$/i.exec(name);
      return m == null ? undefined : { vtsNum: Number(m[1]!), name };
    })
    .filter((e) => e != null)
    .sort((a, b) => a!.vtsNum - b!.vtsNum);

  const titleSets: DvdTitleSetInfo[] = [];
  for (const entry of ifoEntries) {
    const ifoPath = join(videoDir, entry!.name);
    let pgcs: DvdPgcInfo[];
    try {
      const buf = await readFile(ifoPath);
      pgcs = parseVtsIfo(buf);
    } catch (err) {
      console.error(`Failed to parse ${ifoPath}`, err);
      continue;
    }
    if (pgcs.length === 0) continue;
    const vobPaths = await listVobParts(videoDir, pad2(entry!.vtsNum));
    if (vobPaths.length === 0) continue;
    titleSets.push({ vtsNum: entry!.vtsNum, ifoPath, vobPaths, pgcs });
  }

  const baseName = videoDir.toLowerCase().endsWith('video_ts')
    ? (videoDir.split(/[\\/]/).slice(-2, -1)[0] || 'DVD')
    : (videoDir.split(/[\\/]/).at(-1) || 'DVD');

  return { dvdDir: videoDir, baseName, titleSets };
}
