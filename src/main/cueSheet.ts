import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';


// CUE sheets ("image + cue") describe the tracks of one audio file. This turns them into ffprobe-like
// chapters, so formats that never have chapters themselves (FLAC, APE, ...) show their tracks like
// chapters on the timeline, ready to be selected and cut without re-encoding.

type CueTrack = {
  index: number,
  title?: string | undefined,
  performer?: string | undefined,
  startMs?: number | undefined,
};

export type CueChapter = {
  id: number,
  time_base: string,
  start: number,
  start_time: string,
  end: number,
  end_time: string,
  tags: { title: string },
};

// "MM:SS:FF" where FF are 75ths of a second -> milliseconds
export function cueTimeToMs(str: string) {
  const m = /^(\d+):([0-5]?\d):(\d{1,3})$/.exec(str.trim());
  if (m == null) return undefined;
  return Math.round(((Number(m[1]!) * 60) + Number(m[2]!) + (Number(m[3]!) / 75)) * 1000);
}

// Extract the track start times and titles. Only single-FILE cue sheets (one audio "image") are
// supported: with multiple FILE entries, INDEX times are relative to each file and would be wrong
// on the timeline.
export function parseCueSheet(cueText: string): CueTrack[] {
  const fileLines = cueText.match(/^\s*FILE\s+"?([^"\r\n]+?)"?\s+\w+\s*$/gim);
  if (fileLines == null || fileLines.length > 1) return [];

  const tracks: CueTrack[] = [];
  let albumPerformer: string | undefined;
  for (const lineRaw of cueText.split(/\r?\n/)) {
    const line = lineRaw.trim();
    let m;
    if ((m = /^TRACK\s+(\d+)\s+/i.exec(line)) != null) {
      tracks.push({ index: Number(m[1]) });
    } else if ((m = /^TITLE\s+"?(.*?)"?\s*$/i.exec(line)) != null) {
      const last = tracks[tracks.length - 1];
      if (last != null && last.title == null) last.title = m[1]!;
    } else if ((m = /^PERFORMER\s+"?(.*?)"?\s*$/i.exec(line)) != null) {
      const last = tracks[tracks.length - 1];
      if (last == null) albumPerformer = m[1]!;
      else if (last.performer == null) last.performer = m[1]!;
    } else if ((m = /^INDEX\s+0?1\s+(\S+)\s*$/i.exec(line)) != null) {
      const ms = cueTimeToMs(m[1]!);
      const last = tracks[tracks.length - 1];
      if (ms != null && last != null && last.startMs == null) last.startMs = ms;
    }
  }
  // The album-level PERFORMER applies to all tracks without their own
  for (const track of tracks) {
    if (track.performer == null) track.performer = albumPerformer;
  }
  return tracks.filter((track) => track.startMs != null).toSorted((a, b) => a.startMs! - b.startMs!);
}

function makeTrackTitle(track: CueTrack) {
  const num = String(track.index).padStart(2, '0');
  const name = track.title != null || track.performer != null
    ? [track.performer, track.title].filter(Boolean).join(' - ')
    : `Track ${num}`;
  return `${num}. ${name}`;
}

export function cueSheetToChapters(cueText: string, durationMs?: number): CueChapter[] {
  const tracks = parseCueSheet(cueText);
  const usable = durationMs == null ? tracks : tracks.filter((track) => track.startMs! < durationMs);
  return usable.map((track, i) => {
    const startMs = track.startMs!;
    const next = usable[i + 1]?.startMs;
    const endMs = next ?? (durationMs != null ? Math.max(durationMs, startMs) : startMs + 240000);
    return {
      id: i,
      time_base: '1/1000',
      start: startMs,
      start_time: (startMs / 1000).toFixed(6),
      end: endMs,
      end_time: (endMs / 1000).toFixed(6),
      tags: { title: makeTrackTitle(track) },
    };
  });
}

// .cue files may be UTF-8 or (commonly for Russian rips) Windows-1251 encoded
function decodeCueBuffer(buf: Buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder('windows-1251').decode(buf);
    } catch {
      return buf.toString('utf8');
    }
  }
}

async function readCueText(audioPath: string): Promise<string | undefined> {
  const dir = dirname(audioPath);
  const base = basename(audioPath);
  // First try the cue sheet named like the audio file, then any other .cue in the same folder
  // that references this audio file in its FILE line
  const candidates = [`${base.replace(/\.[^.]+$/, '')}.cue`];
  try {
    const entries = await readdir(dir);
    for (const entry of entries) {
      if (entry.toLowerCase().endsWith('.cue') && entry !== candidates[0]) candidates.push(entry);
    }
  } catch {
    // directory not readable
  }
  for (const candidate of candidates) {
    try {
      const buf = await readFile(join(dir, candidate));
      const text = decodeCueBuffer(buf);
      if (candidate === candidates[0]) return text;
      const m = /^\s*FILE\s+"?([^"\r\n]+?)"?\s+\w+\s*$/im.exec(text);
      if (m != null && m[1]!.trim().toLowerCase() === base.toLowerCase()) return text;
    } catch {
      // candidate not readable
    }
  }
  return undefined;
}

// A dropped .cue file references its audio file via the FILE line: resolve it to an existing
// audio file path (tolerating Windows paths and filename case differences), so the app can open
// the audio and import the cue's tracks.
export async function resolveCueAudioPath(cuePath: string): Promise<string | undefined> {
  try {
    const buf = await readFile(cuePath);
    const text = decodeCueBuffer(buf);
    const m = /^\s*FILE\s+"?([^"\r\n]+?)"?\s+\w+\s*$/im.exec(text);
    if (m == null) return undefined;
    const raw = m[1]!.trim().replace(/\\/g, '/');
    const dir = dirname(cuePath);
    const candidates = [join(dir, raw), join(dir, basename(raw))];
    for (const candidate of candidates) {
      try {
        const fileStat = await stat(candidate);
        if (fileStat.isFile()) return candidate;
      } catch { /* candidate missing */ }
    }
    // Filename may differ in case (common with rips)
    try {
      const entries = await readdir(dir);
      const lower = basename(raw).toLowerCase();
      const match = entries.find((entry) => entry.toLowerCase() === lower);
      if (match != null) return join(dir, match);
    } catch { /* directory not readable */ }
    return undefined;
  } catch {
    return undefined;
  }
}

// Look for a cue sheet for the given audio file: an external .cue next to it, else an embedded
// cuesheet tag (FLAC tags, APEv2). Returns ffprobe-shaped chapters.
export async function readCueChapters({ path: audioPath, duration, embeddedCue }: {
  path: string,
  duration?: number | undefined,
  embeddedCue?: string | undefined,
}) {
  // dynamic import because logger.ts imports electron, and this module is also unit-tested
  const { default: logger } = await import('./logger.js');
  try {
    const cueText = await readCueText(audioPath) ?? embeddedCue;
    if (cueText == null) return [];
    const durationMs = duration != null && Number.isFinite(duration) ? Math.round(duration * 1000) : undefined;
    const chapters = cueSheetToChapters(cueText, durationMs);
    if (chapters.length > 0) logger.info('Found cue sheet tracks', chapters.length, audioPath);
    return chapters;
  } catch (err) {
    logger.error('Failed to read cue sheet', err);
    return [];
  }
}
