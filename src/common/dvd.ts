// DVD-Video support: parse the .IFO files of a VIDEO_TS folder to get the chapters ("programs")
// and the underlying cells ("VOBUs" chains) of every title set, then extract chapters by copying
// the original VOB sectors byte-for-byte. No re-encoding, no remuxing: the result is the exact
// original VOB data, so chapter files stay fully DVD-compliant (NAV packets included).
//
// Layout reference: libdvdread ifo_types.h (all integers big-endian, sectors are 2048 bytes).
// This module is pure (no fs/electron/node types) so both the main process and the renderer can use it.

const IFO_SECTOR_SIZE = 2048;

export type DvdCellInfo = {
  index: number,
  firstSector: number,
  lastSector: number,
  durationMs: number,
};

export type DvdChapterInfo = {
  index: number,
  startCell: number, // 1-based cell number
  endCell: number, // 1-based, inclusive
  startMs: number,
  durationMs: number,
};

export type DvdPgcInfo = {
  index: number,
  chapters: DvdChapterInfo[],
  cells: DvdCellInfo[],
  durationMs: number,
  multiAngle: boolean,
};

export type DvdTitleSetInfo = {
  vtsNum: number,
  ifoPath: string,
  vobPaths: string[],
  pgcs: DvdPgcInfo[],
};

export type DvdScanResult = {
  dvdDir: string,
  baseName: string,
  titleSets: DvdTitleSetInfo[],
};

export type SectorRange = { startSector: number, endSector: number };

export type ExtractJob = {
  outPath: string,
  ranges: SectorRange[],
};

export type ExtractProgress = {
  doneJobs: number,
  totalJobs: number,
  currentJob: number, // 1-based
  percent: number, // 0..100 over all jobs
};

const u16 = (dv: DataView, off: number) => dv.getUint16(off, false);
const u32 = (dv: DataView, off: number) => dv.getUint32(off, false);

const bcd = (b: number) => ((b >> 4) & 0xf) * 10 + (b & 0xf);

// dvd_time_t: BCD hours/min/sec + BCD frame with 2 high bits = frame rate flag (1=25fps, 3=29.97fps)
export function dvdTimeToMs(dv: DataView, off: number) {
  const hours = bcd(dv.getUint8(off));
  const minutes = bcd(dv.getUint8(off + 1));
  const seconds = bcd(dv.getUint8(off + 2));
  const frameByte = dv.getUint8(off + 3);
  const fps = (frameByte >> 6) === 3 ? 30000 / 1001 : 25;
  const frames = bcd(frameByte & 0x3f);
  return ((hours * 3600) + (minutes * 60) + seconds) * 1000 + Math.round((frames * 1000) / fps);
}

function parsePgc(dv: DataView, pgcOffset: number, pgcIndex: number): DvdPgcInfo {
  const nrOfPrograms = dv.getUint8(pgcOffset + 2);
  const nrOfCells = dv.getUint8(pgcOffset + 3);
  const pgcDurationMs = dvdTimeToMs(dv, pgcOffset + 4);

  const cellPlaybackOffset = u16(dv, pgcOffset + 0xe8);
  const programMapOffset = u16(dv, pgcOffset + 0xe6);

  const cells: DvdCellInfo[] = [];
  let multiAngle = false;
  for (let i = 0; i < nrOfCells; i += 1) {
    const e = pgcOffset + cellPlaybackOffset + (i * 24);
    const blockMode = dv.getUint8(e) & 0x3; // bits 0-1
    const blockType = (dv.getUint8(e) >> 2) & 0x3; // bits 2-3
    if (blockMode !== 0 && blockType === 1) multiAngle = true;
    const durationMs = dvdTimeToMs(dv, e + 4);
    const firstSector = u32(dv, e + 8);
    const lastSector = u32(dv, e + 20);
    cells.push({ index: i + 1, firstSector, lastSector, durationMs });
  }

  // Chapter (program) k starts at cell programMap[k-1] and ends where program k+1 starts (or last cell)
  const programMap: number[] = [];
  for (let i = 0; i < nrOfPrograms; i += 1) programMap.push(dv.getUint8(pgcOffset + programMapOffset + i));

  const chapters: DvdChapterInfo[] = [];
  for (let i = 0; i < nrOfPrograms; i += 1) {
    const startCell = programMap[i]!;
    const endCell = i + 1 < nrOfPrograms ? programMap[i + 1]! - 1 : nrOfCells;
    if (!(startCell >= 1 && startCell <= nrOfCells && endCell >= startCell && endCell <= nrOfCells)) return { index: pgcIndex, chapters: [], cells, durationMs: pgcDurationMs, multiAngle }; // invalid map, skip chapters
    const startMs = cells.slice(0, startCell - 1).reduce((acc, c) => acc + c.durationMs, 0);
    const durationMs = cells.slice(startCell - 1, endCell).reduce((acc, c) => acc + c.durationMs, 0);
    chapters.push({ index: i + 1, startCell, endCell, startMs, durationMs });
  }

  return { index: pgcIndex, chapters, cells, durationMs: cells.reduce((acc, c) => acc + c.durationMs, 0) || pgcDurationMs, multiAngle };
}

export function parseVtsIfo(data: Uint8Array): DvdPgcInfo[] {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 12 || Array.from(data.subarray(0, 12), (b) => String.fromCharCode(b)).join('') !== 'DVDVIDEO-VTS') throw new Error('Not a DVD-Video IFO file (missing DVDVIDEO-VTS identifier)');

  const pgcitSector = u32(dv, 0xcc);
  if (pgcitSector === 0) return [];
  const pgcitOffset = pgcitSector * IFO_SECTOR_SIZE;
  if (pgcitOffset + 8 > data.length) return [];

  const nrOfPgc = u16(dv, pgcitOffset);
  const pgcs: DvdPgcInfo[] = [];
  for (let i = 0; i < nrOfPgc; i += 1) {
    const srp = pgcitOffset + 8 + (i * 8);
    const startByte = u32(dv, srp + 4);
    const pgcOffset = pgcitOffset + startByte;
    if (pgcOffset + 0xec > data.length) continue;
    const pgc = parsePgc(dv, pgcOffset, pgcs.length + 1);
    // Skip empty/menu-like PGCs (no real playback cells)
    const hasContent = pgc.cells.some((c) => c.lastSector > 0 && c.durationMs > 0);
    if (hasContent && pgc.chapters.length > 0) pgcs.push(pgc);
  }
  return pgcs;
}

// Sectors of the "VOBS" (the VTS_XX_1..N.VOB set) are relative to the start of the set
// The "main feature" is the longest program chain across all title sets (concert discs
// usually have exactly one real title; menu-like PGCs are already skipped by the parser).
export function findLongestPgc(scan: DvdScanResult): { titleSet: DvdTitleSetInfo, pgc: DvdPgcInfo } | undefined {
  let best: { titleSet: DvdTitleSetInfo, pgc: DvdPgcInfo } | undefined;
  for (const titleSet of scan.titleSets) {
    for (const pgc of titleSet.pgcs) {
      if (best == null || pgc.durationMs > best.pgc.durationMs) best = { titleSet, pgc };
    }
  }
  return best;
}

export function chapterSectorRanges(pgc: DvdPgcInfo, chapterIndex: number): SectorRange[] {
  const chapter = pgc.chapters[chapterIndex - 1];
  if (chapter == null) throw new Error(`Chapter ${chapterIndex} not found`);
  const ranges: SectorRange[] = [];
  for (let c = chapter.startCell; c <= chapter.endCell; c += 1) {
    const cell = pgc.cells[c - 1]!;
    if (cell.lastSector < cell.firstSector) continue;
    const last = ranges[ranges.length - 1];
    if (last != null && cell.firstSector === last.endSector + 1) {
      last.endSector = cell.lastSector; // merge adjacent
    } else {
      ranges.push({ startSector: cell.firstSector, endSector: cell.lastSector });
    }
  }
  return ranges;
}
