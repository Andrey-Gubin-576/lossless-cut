import { createWriteStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';

import type { ExtractJob, ExtractProgress } from '../common/dvd.js';

// Extracts DVD chapters by copying the original VOB sectors byte-for-byte (no re-encode, no remux,
// NAV packets preserved). Sector offsets are relative to the concatenated VOBS (VTS_XX_1..N.VOB),
// so a "part" here is one VTS_XX_N.VOB file.

const SECTOR_SIZE = 2048;
const COPY_CHUNK = 8 * 1024 * 1024;

type Part = { path: string, startByte: number, endByte: number };

async function buildParts(vobPaths: string[]) {
  const parts: Part[] = [];
  let pos = 0;
  for (const path of vobPaths) {
    const { size } = await stat(path);
    parts.push({ path, startByte: pos, endByte: pos + size });
    pos += size;
  }
  if (parts.length === 0) throw new Error('No VOB files found for this title set');
  return parts;
}

export async function extractDvdJobs({ vobPaths, jobs, onProgress }: {
  vobPaths: string[],
  jobs: ExtractJob[],
  onProgress?: (p: ExtractProgress) => void,
}) {
  const parts = await buildParts(vobPaths);

  const totalBytes = jobs.reduce((acc, job) => acc + job.ranges.reduce((a, r) => a + ((r.endSector - r.startSector + 1) * SECTOR_SIZE), 0), 0);
  if (totalBytes === 0) throw new Error('Nothing to extract');
  const maxEndByte = jobs.reduce((acc, job) => Math.max(acc, ...job.ranges.map((r) => (r.endSector + 1) * SECTOR_SIZE)), 0);
  if (maxEndByte > parts[parts.length - 1]!.endByte) throw new Error('Chapter data extends beyond the VOB files');

  let copiedBytes = 0;
  const openedHandles = new Map<string, Awaited<ReturnType<typeof open>>>();

  const readAt = async (part: Part, position: number, length: number) => {
    let fh = openedHandles.get(part.path);
    if (fh == null) {
      fh = await open(part.path, 'r');
      openedHandles.set(part.path, fh);
    }
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, position - part.startByte);
    return buf.subarray(0, bytesRead);
  };

  try {
    for (const [jobIndex, job] of jobs.entries()) {
      const out = createWriteStream(job.outPath);
      let writeError: Error | undefined;
      out.on('error', (err) => { writeError = err; });

      for (const range of job.ranges) {
        let pos = range.startSector * SECTOR_SIZE;
        const end = (range.endSector + 1) * SECTOR_SIZE;
        while (pos < end) {
          if (writeError != null) throw writeError;
          const part = parts.find((p) => pos >= p.startByte && pos < p.endByte);
          if (part == null) throw new Error(`Sector ${Math.floor(pos / SECTOR_SIZE)} not found in VOB files`);
          const toRead = Math.min(COPY_CHUNK, end - pos, part.endByte - pos);
          // eslint-disable-next-line no-await-in-loop
          const buf = await readAt(part, pos, toRead);
          const canContinue = out.write(buf);
          if (writeError != null) throw writeError;
          // eslint-disable-next-line no-await-in-loop
          if (!canContinue) await new Promise<void>((resolve, reject) => { out.once('drain', () => resolve()); out.once('error', reject); });
          pos += toRead;
          copiedBytes += toRead;
          onProgress?.({
            doneJobs: jobIndex,
            totalJobs: jobs.length,
            currentJob: jobIndex + 1,
            percent: Math.min(100, Math.round((copiedBytes / totalBytes) * 100)),
          });
        }
      }

      // eslint-disable-next-line no-await-in-loop
      await new Promise<void>((resolve, reject) => {
        out.end(() => resolve());
        out.on('error', reject);
      });
    }
  } finally {
    for (const fh of openedHandles.values()) await fh.close().catch(() => {});
  }
}
