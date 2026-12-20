import { Fragment, memo, useMemo, useState } from 'react';
import type { MotionStyle } from 'motion/react';
import { motion } from 'motion/react';
import { FaMouse } from 'react-icons/fa';
import { useTranslation, Trans } from 'react-i18next';

import SetCutpointButton from './components/SetCutpointButton';
import SimpleModeButton from './components/SimpleModeButton';
import useUserSettings from './hooks/useUserSettings';
import type { StateSegment } from './types';
import type { KeyBinding } from '../../common/types';
import { splitKeyboardKeys } from './util';
import { getModifier } from './hooks/useTimelineScroll';
import Kbd from './components/Kbd';
import mainApi from './mainApi';
import gybinImg from './gybin.png';
import santaHatImg from './santa-hat.png';

// Festive season (New Year): the Gubin photo on the start screen wears a Santa hat, VLC-style.
// Must match isHolidaySeason in main/index.ts: Dec 15 - Jan 14, by the machine's current date.
function isHolidaySeason(date = new Date()) {
  const month = date.getMonth(); // 0-based
  const dayOfMonth = date.getDate();
  return (month === 11 && dayOfMonth >= 15) || (month === 0 && dayOfMonth <= 14);
}


function Keys({ keys }: { keys: string | undefined }) {
  if (keys == null || keys === '') {
    return <kbd>UNBOUND</kbd>;
  }
  const split = splitKeyboardKeys(keys);
  return split.map((key, i) => (
    <Fragment key={key}><Kbd code={key} />{i < split.length - 1 && <span style={{ fontSize: '.7em', marginLeft: '-.2em', marginRight: '-.2em' }}>{' + '}</span>}</Fragment>
  ));
}

// Gubin edition: self-contained child so <Trans i18nKey="noFileLoadedSetCutpointsHint"> can interpolate it
// via <8></8> without losing the dynamic modifier text (a raw <span> child would be stripped by react-i18next).
function MouseModifierHint({ modifier }: { modifier: string }) {
  return <span><kbd style={{ marginRight: '.1em' }}>{modifier}</kbd></span>;
}

const dropzoneStyle: MotionStyle = {
  position: 'absolute',
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
  color: 'var(--gray-12)',
  margin: '2em',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  alignItems: 'center',
  whiteSpace: 'nowrap',
  borderWidth: '.7em',
  borderStyle: 'dashed',
  borderColor: 'var(--gray-3)',
};

function NoFileLoaded({ currentCutSeg, onClick, keyBindingByAction }: {
  currentCutSeg: StateSegment | undefined,
  onClick: () => void,
  keyBindingByAction: Record<string, KeyBinding>,
}) {
  const { t } = useTranslation();
  const { simpleMode, segmentMouseModifierKey } = useUserSettings();
  const [dragging, setDragging] = useState(false);

  const currentCutSegOrDefault = useMemo(() => currentCutSeg ?? { segColorIndex: 0 }, [currentCutSeg]);

  return (
    <motion.div
      className="no-user-select"
      style={dropzoneStyle}
      animate={{ borderColor: dragging ? 'var(--gray-9)' : 'var(--gray-3)' }}
      onDragOver={() => setDragging(true)}
      onDragLeave={() => setDragging(false)}
      role="button"
      onClick={onClick}
    >
      <div style={{ fontSize: '1.7em', textTransform: 'uppercase', color: 'var(--gray-11)', marginBottom: '.1em' }}>{t('DROP FILE(S)')}</div>

      <div style={{ fontSize: '1.3em', color: 'var(--gray-11)', marginBottom: '.1em' }}>
        <Trans>See <b>Help</b> menu for help</Trans>
      </div>

      <div style={{ fontSize: '1.3em', color: 'var(--gray-11)' }}>
        <Trans i18nKey="noFileLoadedSetCutpointsHint"><SetCutpointButton currentCutSeg={currentCutSegOrDefault} side="start" style={{ verticalAlign: 'middle' }} /> <SetCutpointButton currentCutSeg={currentCutSegOrDefault} side="end" style={{ verticalAlign: 'middle' }} />, <Keys keys={keyBindingByAction['setCutStart']?.keys} /> <Keys keys={keyBindingByAction['setCutEnd']?.keys} /> or <MouseModifierHint modifier={getModifier(segmentMouseModifierKey)} />+<FaMouse style={{ marginRight: '.1em', verticalAlign: 'middle' }} /> to set cutpoints</Trans>
      </div>

      <div style={{ fontSize: '1.3em', color: 'var(--gray-11)' }} role="button" onClick={(e) => e.stopPropagation()}>
        {simpleMode ? (
          <Trans><SimpleModeButton style={{ verticalAlign: 'middle' }} /> to show advanced view</Trans>
        ) : (
          <Trans><SimpleModeButton style={{ verticalAlign: 'middle' }} /> to show simple view</Trans>
        )}
      </div>

      <div
        style={{ position: 'relative', margin: '.3em', cursor: 'pointer' }}
        title={t('Open link in browser')}
        role="button"
        onClick={(e) => { e.stopPropagation(); mainApi.openExternal('https://www.youtube.com/@andreygybin'); }}
      >
        <img src={gybinImg} alt="Андрей Губин" style={{ height: '220px', maxWidth: '30em', objectFit: 'contain', display: 'block' }} />
        {isHolidaySeason() && (
          // the hat graphic is taken from VLC's festive icon (share/icons/256x256/vlc-xmas.png, GPL-2.0+)
          // placement fitted in GIMP on the full-size photo (411×700): hat 195×115 at (28, 18),
          // scaled here to the 129×220 render → 61×36px at (9, 6)
          <img src={santaHatImg} alt="" aria-hidden style={{ position: 'absolute', width: '47.5%', top: '2.6%', left: '6.8%', pointerEvents: 'none' }} />
        )}
      </div>
    </motion.div>
  );
}

export default memo(NoFileLoaded);
