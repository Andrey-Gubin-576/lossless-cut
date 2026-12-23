// Writes segment info (e.g. tracks imported from a cue sheet) as metadata tags to each exported
// file: "07. ABBA - If It Wasn't For The Nights" -> title="If It Wasn't For The Nights",
// artist="ABBA", track="07". Segment tags (from project files/EDL) take priority over the label.
// Kept dependency-free so it can be unit tested without a browser environment.
export function parseSegmentLabel(label: string): { track?: string | undefined, artist?: string | undefined, title?: string | undefined } {
  let rest = label.trim();
  // the number only counts as a track number when followed by an explicit separator
  // (". 1 Foo" is a song *called* "1 Foo", not track 1)
  const trackMatch = /^(\d{1,3})\s*[.)\-–—]\s+/.exec(rest);
  const track = trackMatch?.[1];
  if (trackMatch) rest = rest.slice(trackMatch[0].length).trim();
  const sepIndex = rest.indexOf(' - ');
  if (sepIndex !== -1) {
    const artist = rest.slice(0, sepIndex).trim();
    const title = rest.slice(sepIndex + 3).trim();
    if (artist && title) return { track, artist, title };
  }
  return { track, title: rest || undefined };
}

const tagString = (value: unknown) => {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number') return String(value);
  return undefined;
};

export function getSegmentMetadataArgs({ name, tags }: { name?: string | undefined, tags?: Record<string, string> | undefined }) {
  const meta: { title?: string, artist?: string, track?: string } = {};

  const tagTitle = tagString(tags?.['title']);
  const tagArtist = tagString(tags?.['artist']);
  const tagTrack = tagString(tags?.['track']);
  if (tagTitle != null) meta.title = tagTitle;
  if (tagArtist != null) meta.artist = tagArtist;
  if (tagTrack != null) meta.track = tagTrack;

  if (name != null && name.trim() !== '') {
    const parsed = parseSegmentLabel(name);
    if (meta.title == null && parsed.title != null) meta.title = parsed.title;
    if (meta.artist == null && parsed.artist != null) meta.artist = parsed.artist;
    if (meta.track == null && parsed.track != null) meta.track = parsed.track;
  }

  // deterministic order: title, artist, track
  return (['title', 'artist', 'track'] as const).flatMap((key) => {
    const value = meta[key];
    return value != null ? ['-metadata', `${key}=${value}`] : [];
  });
}
