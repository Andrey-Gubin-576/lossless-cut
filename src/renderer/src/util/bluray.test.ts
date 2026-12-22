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

const { findBdmvDirPath, readBdmvStreams } = await import('./bluray');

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

test('readBdmvStreams lists .m2ts largest first and ignores other files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bdmv-streams-'));
  const stream = join(root, 'BDMV', 'STREAM');
  await mkdir(stream, { recursive: true });
  await writeFile(join(stream, '00003.m2ts'), Buffer.alloc(30));
  await writeFile(join(stream, '00001.m2ts'), Buffer.alloc(50));
  await writeFile(join(stream, '00002.m2ts'), Buffer.alloc(40));
  await writeFile(join(stream, '00004.M2TS'), Buffer.alloc(10)); // uppercase extension also matches
  await writeFile(join(stream, 'index.bdmv'), 'x'); // non-stream files are ignored
  await writeFile(join(root, 'BDMV', 'MovieObject.bdmv'), 'x');

  const files = await readBdmvStreams(join(root, 'BDMV'));
  expect(files?.map(fileName)).toEqual(['00001.m2ts', '00002.m2ts', '00003.m2ts', '00004.M2TS']);
});

test('readBdmvStreams returns undefined when there is no STREAM folder or no .m2ts files', async () => {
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
