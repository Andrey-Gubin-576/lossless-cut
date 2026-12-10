import { describe, expect, it } from 'vitest';

import { cueSheetToChapters, cueTimeToMs, parseCueSheet } from './cueSheet.js';

const sampleCue = `REM GENRE "Rock"
REM DATE 1988
PERFORMER "Кино"
TITLE "Группа крови"
FILE "CDImage.wav" WAVE
  TRACK 01 AUDIO
    TITLE "Группа крови"
    INDEX 01 00:00:00
  TRACK 02 AUDIO
    TITLE "Закрой за мной дверь"
    INDEX 01 04:32:74
  TRACK 03 AUDIO
    TITLE "Лето"
    PERFORMER "Другой"
    INDEX 01 08:01:33
`;

describe('cueTimeToMs', () => {
  it('converts MM:SS:FF to ms', () => {
    expect(cueTimeToMs('00:00:00')).toBe(0);
    expect(cueTimeToMs('01:00:00')).toBe(60000);
    expect(cueTimeToMs('04:32:74')).toBe(272987);
  });

  it('returns undefined for invalid values', () => {
    expect(cueTimeToMs('garbage')).toBeUndefined();
    expect(cueTimeToMs('01:60:00')).toBeUndefined();
  });
});

describe('parseCueSheet', () => {
  it('parses tracks with titles and performers', () => {
    const tracks = parseCueSheet(sampleCue);
    expect(tracks).toHaveLength(3);
    expect(tracks[0]).toMatchObject({ index: 1, title: 'Группа крови', startMs: 0 });
    expect(tracks[1]).toMatchObject({ index: 2, title: 'Закрой за мной дверь', startMs: 272987 });
    expect(tracks[2]).toMatchObject({ index: 3, title: 'Лето', performer: 'Другой', startMs: 481440 });
  });

  it('rejects multi-FILE cue sheets', () => {
    const multi = `FILE "a.flac" WAVE
  TRACK 01 AUDIO
    INDEX 01 00:00:00
FILE "b.flac" WAVE
  TRACK 01 AUDIO
    INDEX 01 00:00:00
`;
    expect(parseCueSheet(multi)).toHaveLength(0);
  });

  it('rejects a file without any tracks', () => {
    expect(parseCueSheet('FILE "x.wav" WAVE')).toHaveLength(0);
  });
});

describe('cueSheetToChapters', () => {
  it('builds ffprobe-like chapters with sequential ends and duration for the last track', () => {
    const chapters = cueSheetToChapters(sampleCue, 600000);
    expect(chapters).toHaveLength(3);
    expect(chapters[0]).toMatchObject({
      id: 0,
      time_base: '1/1000',
      start: 0,
      end: 272987,
      tags: { title: '01. Кино - Группа крови' },
    });
    expect(chapters[1]).toMatchObject({ end: 481440, tags: { title: '02. Кино - Закрой за мной дверь' } });
    expect(chapters[2]).toMatchObject({ start: 481440, end: 600000, tags: { title: '03. Другой - Лето' } });
    expect(Number(chapters[0]?.start_time)).toBe(0);
    expect(Number(chapters[0]?.end_time)).toBe(272987 / 1000);
  });

  it('falls back to "Track NN" when the track has no title', () => {
    const chapters = cueSheetToChapters('FILE "x.wav" WAVE\n  TRACK 01 AUDIO\n    INDEX 01 00:00:00\n', 120000);
    expect(chapters[0]?.tags.title).toBe('01. Track 01');
  });

  it('drops tracks starting beyond the file duration', () => {
    const chapters = cueSheetToChapters(sampleCue, 300000);
    expect(chapters).toHaveLength(2);
    expect(chapters[1]).toMatchObject({ end: 300000 });
  });
});

import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveCueAudioPath } from './cueSheet.js';

describe('resolveCueAudioPath', () => {
  it('resolves the audio file referenced by a dropped cue sheet', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lc-cue-test-'));
    const audioPath = join(dir, 'CDImage.wav');
    await writeFile(audioPath, 'fake');
    const cuePath = join(dir, 'album.cue');
    await writeFile(cuePath, 'FILE "CDImage.wav" WAVE\n  TRACK 01 AUDIO\n    INDEX 01 00:00:00\n');
    expect(await resolveCueAudioPath(cuePath)).toBe(audioPath);
  });

  it('tolerates windows-style paths and filename case differences', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lc-cue-test-'));
    const audioPath = join(dir, 'ABBA - Album.flac');
    await writeFile(audioPath, 'fake');
    const cuePath = join(dir, 'album.cue');
    await writeFile(cuePath, 'FILE "c:\\music\\abba - ALBUM.FLAC" WAVE\n');
    const resolved = await resolveCueAudioPath(cuePath);
    expect(resolved?.toLowerCase()).toBe(audioPath.toLowerCase());
  });

  it('returns undefined when the audio file is missing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lc-cue-test-'));
    const cuePath = join(dir, 'album.cue');
    await writeFile(cuePath, 'FILE "missing.wav" WAVE\n');
    expect(await resolveCueAudioPath(cuePath)).toBeUndefined();
  });
});
