import { describe, expect, it } from 'vitest';

import { chapterSectorRanges, dvdTimeToMs, parseVtsIfo } from '../common/dvd.js';

// Builds a minimal-but-valid VTS IFO buffer with the given PGC structure,
// mirroring the byte layout verified against libdvdread/dvdauthor (see dvdIfo.ts).
function buildTestIfo({ programMap, cells, fpsFlag = 0x40 }: {
  programMap: number[],
  cells: Array<{ firstSector: number, lastSector: number, durationMs: number }>,
  fpsFlag?: number,
}) {
  const IFO_SECTOR = 2048;
  const pgcitSector = 2;
  const pgcitOffset = pgcitSector * IFO_SECTOR;

  const nrOfPrograms = programMap.length;
  const nrOfCells = cells.length;

  const programMapOffset = 0xec; // right after the PGC header
  const cellPlaybackOffset = programMapOffset + nrOfPrograms;
  const cellPositionOffset = cellPlaybackOffset + (nrOfCells * 24);

  const pgcLength = cellPositionOffset + (nrOfCells * 4);
  const pgcStartByte = 16; // pgcit header (8) + one pgci_srp (8)
  const buf = Buffer.alloc(pgcitOffset + pgcStartByte + pgcLength);

  buf.write('DVDVIDEO-VTS', 0, 'latin1');
  buf.writeUInt32BE(pgcitSector, 0xcc);

  // PGCIT header
  buf.writeUInt16BE(1, pgcitOffset); // nr_of_pgci_srp
  buf.writeUInt16BE(0, pgcitOffset + 2);
  buf.writeUInt32BE(pgcStartByte + pgcLength - 1, pgcitOffset + 4); // last_byte
  // pgci_srp: entry id, block flags, ptl mask, start byte
  buf.writeUInt32BE(pgcStartByte, pgcitOffset + 8 + 4);

  const pgc = pgcitOffset + pgcStartByte;
  buf.writeUInt16BE(0, pgc);
  buf[pgc + 2] = nrOfPrograms;
  buf[pgc + 3] = nrOfCells;

  const timeMs = (ms: number) => {
    const hours = Math.floor(ms / 3600000);
    const minutes = Math.floor((ms % 3600000) / 60000);
    const seconds = Math.floor((ms % 60000) / 1000);
    const frames = Math.round(((ms % 1000) / 1000) * 25);
    const bcd = (v: number) => (Math.floor(v / 10) << 4) | (v % 10);
    buf[pgc + 4] = bcd(hours);
    buf[pgc + 5] = bcd(minutes);
    buf[pgc + 6] = bcd(seconds);
    buf[pgc + 7] = fpsFlag | bcd(frames);
    // also fill per-cell playback times below
    return (hours * 3600 + minutes * 60 + seconds) * 1000 + Math.round((frames * 1000) / 25);
  };
  timeMs(cells.reduce((acc, c) => acc + c.durationMs, 0));

  buf.writeUInt16BE(programMapOffset, pgc + 0xe6);
  buf.writeUInt16BE(cellPlaybackOffset, pgc + 0xe8);
  buf.writeUInt16BE(cellPositionOffset, pgc + 0xea);

  programMap.forEach((cell, i) => { buf[pgc + programMapOffset + i] = cell; });

  cells.forEach((cell, i) => {
    const e = pgc + cellPlaybackOffset + (i * 24);
    buf[e] = 0; // no angle block
    buf[e + 2] = 0; // still time
    buf[e + 3] = 0; // cell command
    const hours = Math.floor(cell.durationMs / 3600000);
    const minutes = Math.floor((cell.durationMs % 3600000) / 60000);
    const seconds = Math.floor((cell.durationMs % 60000) / 1000);
    const frames = Math.round(((cell.durationMs % 1000) / 1000) * 25);
    const bcd = (v: number) => (Math.floor(v / 10) << 4) | (v % 10);
    buf[e + 4] = bcd(hours);
    buf[e + 5] = bcd(minutes);
    buf[e + 6] = bcd(seconds);
    buf[e + 7] = fpsFlag | bcd(frames);
    buf.writeUInt32BE(cell.firstSector, e + 8);
    buf.writeUInt32BE(cell.firstSector, e + 12); // first_ilvu_end_sector
    buf.writeUInt32BE(cell.lastSector, e + 16); // last_vobu_start_sector
    buf.writeUInt32BE(cell.lastSector, e + 20);
    buf.writeUInt16BE(1, pgc + cellPositionOffset + (i * 4)); // vob id
    buf[pgc + cellPositionOffset + (i * 4) + 3] = i + 1; // cell nr
  });

  return buf;
}

describe('dvdIfo', () => {
  it('decodes dvd_time BCD with PAL frame rate', () => {
    const buf = Buffer.from([0x00, 0x00, 0x10, 0x42]); // 0h 0m 10s + 2 frames @25fps
    expect(dvdTimeToMs(new DataView(buf.buffer, buf.byteOffset, buf.byteLength), 0)).toBe(10080);
    const buf2 = Buffer.from([0x00, 0x00, 0x09, 0x61]); // 9s + 21 frames (BCD 0x21)
    expect(dvdTimeToMs(new DataView(buf2.buffer, buf2.byteOffset, buf2.byteLength), 0)).toBe(9840);
  });

  it('parses chapters and cell sectors from an IFO (3 chapters)', () => {
    const buf = buildTestIfo({
      programMap: [1, 2, 3],
      cells: [
        { firstSector: 0, lastSector: 402, durationMs: 10080 },
        { firstSector: 403, lastSector: 815, durationMs: 10080 },
        { firstSector: 816, lastSector: 1225, durationMs: 9840 },
      ],
    });
    const pgcs = parseVtsIfo(buf);
    expect(pgcs).toHaveLength(1);
    const pgc = pgcs[0]!;
    expect(pgc.chapters).toHaveLength(3);
    expect(pgc.multiAngle).toBe(false);
    expect(pgc.chapters[0]).toMatchObject({ startCell: 1, endCell: 1, startMs: 0, durationMs: 10080 });
    expect(pgc.chapters[1]).toMatchObject({ startCell: 2, endCell: 2, startMs: 10080, durationMs: 10080 });
    expect(pgc.chapters[2]).toMatchObject({ startCell: 3, endCell: 3, startMs: 20160, durationMs: 9840 });
    expect(pgc.durationMs).toBe(30000);
  });

  it('maps a chapter spanning multiple cells and merges adjacent sector ranges', () => {
    const buf = buildTestIfo({
      programMap: [1, 3],
      cells: [
        { firstSector: 0, lastSector: 100, durationMs: 10000 },
        { firstSector: 101, lastSector: 200, durationMs: 10000 },
        { firstSector: 201, lastSector: 300, durationMs: 10000 },
      ],
    });
    const [pgc] = parseVtsIfo(buf);
    expect(pgc!.chapters).toHaveLength(2);
    expect(pgc!.chapters[1]).toMatchObject({ startCell: 3, endCell: 3, startMs: 20000 });
    // chapter 2 = cells 3..3 -> one range
    expect(chapterSectorRanges(pgc!, 2)).toEqual([{ startSector: 201, endSector: 300 }]);
    // chapter 1 = cells 1..2 -> merged into a single contiguous range
    expect(chapterSectorRanges(pgc!, 1)).toEqual([{ startSector: 0, endSector: 200 }]);
  });

  it('rejects non-IFO buffers', () => {
    expect(() => parseVtsIfo(Buffer.from('not a dvd file at all........'))).toThrow();
  });
});

import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

import { extractDvdJobs } from './dvd.js';

let tempDir: string | undefined;
afterAll(async () => { if (tempDir != null) await rm(tempDir, { recursive: true, force: true }); });

it('extracts a range spanning multiple VOB parts byte-for-byte', async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'dvd-multipart-'));
  // two "parts" of 10 sectors each, filled with distinguishable pattern bytes
  const mkPattern = (startSector: number) => Buffer.from(Array.from({ length: 10 * 2048 }, (_, i) => (startSector + Math.floor(i / 2048)) % 251));
  const part1 = join(tempDir, 'VTS_01_1.VOB');
  const part2 = join(tempDir, 'VTS_01_2.VOB');
  await writeFile(part1, mkPattern(0));
  await writeFile(part2, mkPattern(10));

  const outPath = join(tempDir, 'out.VOB');
  // sectors 7..13 cross the boundary (part1: 0..9, part2: 10..19)
  await extractDvdJobs({ vobPaths: [part1, part2], jobs: [{ outPath, ranges: [{ startSector: 7, endSector: 13 }] }] });

  const out = await readFile(outPath);
  const concat = Buffer.concat([await readFile(part1), await readFile(part2)]);
  expect(out.length).toEqual((13 - 7 + 1) * 2048);
  expect(out.equals(concat.subarray(7 * 2048, (13 + 1) * 2048))).toBe(true);
});
