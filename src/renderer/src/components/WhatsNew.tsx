import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import semver from 'semver';
import Markdown from 'react-markdown';

import * as Dialog from './Dialog';
import useUserSettings from '../hooks/useUserSettings';
import { appVersion, isMasBuild } from '../util';
import versionsJson from '../versions.json';

import styles from './WhatsNew.module.css';


// see also generateVersions.ts
const versions: { version: string, highlightsMd?: string | undefined }[] = versionsJson;

export default function WhatsNew() {
  const { t } = useTranslation();
  const { lastAppVersion, setLastAppVersion } = useUserSettings();

  const [initialLastAppVersion] = useState(lastAppVersion);

  useEffect(() => {
    setLastAppVersion(appVersion);
  }, [setLastAppVersion]);

  const matchingVersions = useMemo(() => versions
    // skip versions without release notes so the dialog never renders an empty body
    .filter(({ version, highlightsMd }) => highlightsMd != null && semver.gt(version, initialLastAppVersion) && semver.lte(version, appVersion))
    .toSorted(({ version: a }, { version: b }) => semver.compare(b, a)), [initialLastAppVersion]);

  if (initialLastAppVersion === appVersion || matchingVersions.length === 0) return null;

  return (
    <Dialog.Root defaultOpen>
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content style={{ width: '40em' }} aria-describedby={undefined}>
          <Dialog.Title>
            {t('What\'s new in LosslessCut?')}
          </Dialog.Title>

          <div>
            {/* Show only the newest version's changes; all release details live on GitHub */}
            {matchingVersions.slice(0, 1).map(({ version, highlightsMd }) => {
              return (
                <div key={version} className={styles['version']}>
                  {!(isMasBuild && matchingVersions.length === 1) && <h2>v{version}</h2>}

                  {highlightsMd != null && (
                    <Markdown
                      components={{
                        // eslint-disable-next-line react/no-unstable-nested-components
                        code(props) {
                          return <code className="highlighted" {...props} />;
                        },
                      }}
                    >
                      {highlightsMd}
                    </Markdown>
                  )}
                </div>
              );
            })}
          </div>

          <Dialog.CloseButton />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
