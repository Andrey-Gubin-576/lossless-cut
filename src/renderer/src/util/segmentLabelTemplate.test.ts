import { describe, expect, it } from 'vitest';

import { getLabeledSegmentsFileTemplate } from './segmentLabelTemplate';

const defaultTemplate = '${FILENAME}-${CUT_FROM}-${CUT_TO}${SEG_SUFFIX}${EXT}';
const customTemplate = 'custom-${SEG_LABEL}';
const labeled = [
  { name: '01. ABBA - As Good As New' },
  { name: '02. ABBA - Voulez-Vous' },
];

describe('getLabeledSegmentsFileTemplate', () => {
  it('uses segment labels when every segment has a unique name', () => {
    expect(getLabeledSegmentsFileTemplate(defaultTemplate, defaultTemplate, labeled)).toBe('${SEG_LABEL}${EXT}');
  });

  it('keeps the user-customized template untouched', () => {
    expect(getLabeledSegmentsFileTemplate(customTemplate, defaultTemplate, labeled)).toBe(customTemplate);
  });

  it('falls back when some segments have no name', () => {
    expect(getLabeledSegmentsFileTemplate(defaultTemplate, defaultTemplate, [...labeled, { name: undefined }])).toBe(defaultTemplate);
    expect(getLabeledSegmentsFileTemplate(defaultTemplate, defaultTemplate, [{ name: '   ' }])).toBe(defaultTemplate);
  });

  it('falls back when labels would collide', () => {
    expect(getLabeledSegmentsFileTemplate(defaultTemplate, defaultTemplate, [{ name: 'Same' }, { name: 'Same' }])).toBe(defaultTemplate);
  });

  it('falls back when there are no segments', () => {
    expect(getLabeledSegmentsFileTemplate(defaultTemplate, defaultTemplate, [])).toBe(defaultTemplate);
  });
});
