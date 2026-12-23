import { describe, expect, it } from 'vitest';

import { getSegmentMetadataArgs, parseSegmentLabel } from './segmentMetadata';

describe('parseSegmentLabel', () => {
  it('parses cue sheet style labels', () => {
    expect(parseSegmentLabel("07. ABBA - If It Wasn't For The Nights")).toEqual({ track: '07', artist: 'ABBA', title: "If It Wasn't For The Nights" });
    expect(parseSegmentLabel('01 - ABBA - Voulez-Vous')).toEqual({ track: '01', artist: 'ABBA', title: 'Voulez-Vous' });
  });

  it('parses labels without artist', () => {
    expect(parseSegmentLabel('05. Intro')).toEqual({ track: '05', title: 'Intro' });
    expect(parseSegmentLabel('Just a name')).toEqual({ title: 'Just a name' });
  });

  it('does not treat a leading number as a track number without an explicit separator', () => {
    expect(parseSegmentLabel('99 Luftballons')).toEqual({ title: '99 Luftballons' });
    expect(parseSegmentLabel('7 Rings')).toEqual({ title: '7 Rings' });
    expect(parseSegmentLabel('3 Doors Down - Kryptonite')).toEqual({ artist: '3 Doors Down', title: 'Kryptonite' });
  });
});

describe('getSegmentMetadataArgs', () => {
  it('builds -metadata args from the segment label', () => {
    expect(getSegmentMetadataArgs({ name: "07. ABBA - If It Wasn't For The Nights" })).toStrictEqual([
      '-metadata', 'title=If It Wasn\'t For The Nights',
      '-metadata', 'artist=ABBA',
      '-metadata', 'track=07',
    ]);
  });

  it('lets segment tags take priority over the label', () => {
    expect(getSegmentMetadataArgs({ name: '01. Wrong - Wrong', tags: { artist: 'Real Artist' } })).toStrictEqual([
      '-metadata', 'title=Wrong',
      '-metadata', 'artist=Real Artist',
      '-metadata', 'track=01',
    ]);
  });

  it('returns no args for unnamed segments', () => {
    expect(getSegmentMetadataArgs({})).toStrictEqual([]);
    expect(getSegmentMetadataArgs({ name: '   ' })).toStrictEqual([]);
  });
});
