// When cutting labeled segments (e.g. tracks imported from a cue sheet) with the default file name
// template, name the output files after the segment labels alone (e.g. "01. Artist - Title.flac")
// instead of the long default (source file name + timecodes + label). The user's own template is
// kept untouched, and it falls back when labels are missing or would collide (duplicate names).
// Kept dependency-free so it can be unit tested without a browser environment.
export function getLabeledSegmentsFileTemplate(template: string, defaultTemplate: string, segments: { name?: string | undefined }[]) {
  if (template !== defaultTemplate || segments.length === 0) return template;
  const labels = segments.map((segment) => segment.name?.trim()).filter((label): label is string => label != null && label !== '');
  if (labels.length !== segments.length) return template;
  if (new Set(labels).size !== labels.length) return template;
  return '${SEG_LABEL}${EXT}';
}
