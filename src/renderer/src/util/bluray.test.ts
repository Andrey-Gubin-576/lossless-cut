import { test, expect } from 'vitest';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

// bluray.ts resolves node modules the renderer way (window.require, like util.ts and util/path.ts).
// Provide a minimal window shim before importing it, so the test can run in plain Node.
const nodeRequire = createRequire(import.meta.url);
(globalThis as any).window = {
  require: (id: string) => {
    if (id === 'node:path' || id === 'node:fs/promises') return nodeRequire(id);
    throw new Error(`bluray.test.ts: unexpected require(${id})`);
  },
};

const { findBdmvDirPath, readBdmvStreams, parseMplsItems, findBestPlaylistStreams } = await import('./bluray');

const fileName = (path: string) => path.split(/[\\/]/).at(-1)!;

test('findBdmvDirPath resolves a disc root, the BDMV folder itself and rejects other folders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bdmv-root-'));
  const bdmv = join(root, 'BDMV');
  await mkdir(join(bdmv, 'STREAM'), { recursive: true });
  expect(await findBdmvDirPath(root)).toBe(bdmv);
  expect(await findBdmvDirPath(bdmv)).toBe(bdmv);

  const lower = await mkdtemp(join(tmpdir(), 'bdmv-lower-'));
  const lowerBdmv = join(lower, 'bdmv');
  await mkdir(lowerBdmv, { recursive: true });
  expect(await findBdmvDirPath(lower)).toBe(lowerBdmv);
  expect(await findBdmvDirPath(lowerBdmv)).toBe(lowerBdmv);

  const plain = await mkdtemp(join(tmpdir(), 'bdmv-plain-'));
  expect(await findBdmvDirPath(plain)).toBeUndefined();
});

test('readBdmvStreams lists .m2ts and .mts largest first and ignores other files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bdmv-streams-'));
  const stream = join(root, 'BDMV', 'STREAM');
  await mkdir(stream, { recursive: true });
  await writeFile(join(stream, '00003.m2ts'), Buffer.alloc(30));
  await writeFile(join(stream, '00001.m2ts'), Buffer.alloc(50));
  await writeFile(join(stream, '00002.mts'), Buffer.alloc(40)); // AVCHD camcorder extension
  await writeFile(join(stream, '00004.M2TS'), Buffer.alloc(10)); // uppercase extension also matches
  await writeFile(join(stream, 'index.bdmv'), 'x'); // non-stream files are ignored
  await writeFile(join(root, 'BDMV', 'MovieObject.bdmv'), 'x');

  const files = await readBdmvStreams(join(root, 'BDMV'));
  expect(files?.map(fileName)).toEqual(['00001.m2ts', '00002.mts', '00003.m2ts', '00004.M2TS']);
});

test('readBdmvStreams returns undefined when there is no STREAM folder or no stream files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bdmv-empty-'));
  const bdmv = join(root, 'BDMV');
  await mkdir(join(bdmv, 'BACKUP'), { recursive: true });
  expect(await readBdmvStreams(bdmv)).toBeUndefined();

  const noFiles = await mkdtemp(join(tmpdir(), 'bdmv-nofiles-'));
  const noFilesBdmv = join(noFiles, 'BDMV');
  await mkdir(join(noFilesBdmv, 'STREAM'), { recursive: true });
  await writeFile(join(noFilesBdmv, 'index.bdmv'), 'x');
  expect(await readBdmvStreams(noFilesBdmv)).toBeUndefined();
});

// Builds a minimal MPLS binary following the layout of libbluray's mpls_parse.c:
// "MPLS" magic, PlayList start address at offset 8, PlayList block with list_count and
// PlayItems of `len (u16) + clip_id (5 ascii) + "M2TS" (4) + body`.
const buildMpls = (clips: string[], opts?: { version?: string, playlistDirOffset?: number, listCount?: number }) => {
  const version = opts?.version ?? '0100';
  const item = (clip: string) => {
    const body = Buffer.alloc(20);
    body.write(clip, 0, 'ascii');
    body.write('M2TS', 5, 'ascii');
    body.writeUInt32BE(45000 * 10, 12); // in_time
    body.writeUInt32BE(45000 * 20, 16); // out_time
    const head = Buffer.alloc(2);
    head.writeUInt16BE(body.length);
    return Buffer.concat([head, body]);
  };
  const items = clips.map(item);
  const listPos = opts?.playlistDirOffset ?? 40;
  const listBlock = Buffer.alloc(10);
  listBlock.writeUInt32BE(items.reduce((acc, b) => acc + b.length, 0));
  listBlock.writeUInt16BE(opts?.listCount ?? clips.length, 6); // list_count (sub_count stays 0)
  const end = listPos + listBlock.length + items.reduce((acc, b) => acc + b.length, 0);
  const buf = Buffer.alloc(end);
  buf.write('MPLS', 0, 'ascii');
  buf.write(version, 4, 'ascii');
  buf.writeUInt32BE(listPos, 8);
  listBlock.copy(buf, listPos);
  let pos = listPos + listBlock.length;
  for (const b of items) {
    b.copy(buf, pos);
    pos += b.length;
  }
  return buf;
};

test('parseMplsItems reads the clip ids of a playlist in playback order (deduped)', () => {
  expect(parseMplsItems(buildMpls(['00003', '00001', '00002', '00001']))).toEqual(['00003', '00001', '00002']);
});

test('parseMplsItems rejects garbage and truncated playlists', () => {
  expect(parseMplsItems(Buffer.alloc(0))).toBeUndefined();
  expect(parseMplsItems(Buffer.from('NOTMPLS__'))).toBeUndefined();
  const badCodec = buildMpls(['00001']);
  badCodec.write('XXXX', 40 + 10 + 7, 'ascii');
  expect(parseMplsItems(badCodec)).toBeUndefined();
  // list_count larger than the data
  expect(parseMplsItems(buildMpls(['00001'], { listCount: 5 }))).toBeUndefined();
});

test('findBestPlaylistStreams returns the largest playlist in playback order', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bdmv-mpls-'));
  const bdmv = join(root, 'BDMV');
  const stream = join(bdmv, 'STREAM');
  await mkdir(join(bdmv, 'PLAYLIST'), { recursive: true });
  await mkdir(stream, { recursive: true });
  // main movie: two parts in playlist order (00001 small, 00002 big)
  await writeFile(join(stream, '00001.m2ts'), Buffer.alloc(50));
  await writeFile(join(stream, '00002.mts'), Buffer.alloc(100));
  // extras referenced by the small playlist
  await writeFile(join(stream, '00003.m2ts'), Buffer.alloc(20));

  await writeFile(join(bdmv, 'PLAYLIST', '00000.mpls'), buildMpls(['00003'])); // extra (20 bytes)
  await writeFile(join(bdmv, 'PLAYLIST', '00001.MPLS'), buildMpls(['00001', '00002'])); // main movie (150 bytes)

  const files = await findBestPlaylistStreams(bdmv);
  expect(files?.map(fileName)).toEqual(['00001.m2ts', '00002.mts']);

  // AVCHD style: .mpl extension and a single clip
  const avchd = await mkdtemp(join(tmpdir(), 'bdmv-avchd-'));
  const avchdBdmv = join(avchd, 'BDMV');
  await mkdir(join(avchdBdmv, 'PLAYLIST'), { recursive: true });
  const avchdStream = join(avchdBdmv, 'STREAM');
  await mkdir(avchdStream, { recursive: true });
  await writeFile(join(avchdStream, '00000.MTS'), Buffer.alloc(70));
  await writeFile(join(avchdBdmv, 'PLAYLIST', '00000.MPL'), buildMpls(['00000']));
  const avchdFiles = await findBestPlaylistStreams(avchdBdmv);
  expect(avchdFiles?.map(fileName)).toEqual(['00000.MTS']);
});

test('findBestPlaylistStreams skips playlists referencing missing clips and returns undefined without playlists', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bdmv-incomplete-'));
  const bdmv = join(root, 'BDMV');
  await mkdir(join(bdmv, 'PLAYLIST'), { recursive: true });
  await mkdir(join(bdmv, 'STREAM'), { recursive: true });
  await writeFile(join(bdmv, 'STREAM', '00002.m2ts'), Buffer.alloc(10));
  // references 00001 which does not exist -> playlist is skipped
  await writeFile(join(bdmv, 'PLAYLIST', '00000.mpls'), buildMpls(['00001', '00002']));
  expect(await findBestPlaylistStreams(bdmv)).toBeUndefined();

  const noPlaylists = await mkdtemp(join(tmpdir(), 'bdmv-noplaylist-'));
  const noPlaylistsBdmv = join(noPlaylists, 'BDMV');
  await mkdir(join(noPlaylistsBdmv, 'PLAYLIST'), { recursive: true });
  await mkdir(join(noPlaylistsBdmv, 'STREAM'), { recursive: true });
  await writeFile(join(noPlaylistsBdmv, 'STREAM', '00001.m2ts'), Buffer.alloc(10));
  expect(await findBestPlaylistStreams(noPlaylistsBdmv)).toBeUndefined();
});
