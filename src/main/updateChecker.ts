// eslint-disable-next-line import-js/no-extraneous-dependencies
import electron from 'electron';
import semver from 'semver';

import { getAppLinkUrl } from '../common/websiteUrls.js';
import logger from './logger.js';


const { app } = electron;


export type LatestRelease = {
  tagName: string,
  version: string,
  installerUrl: string | undefined,
  installerName: string | undefined,
};

// This fork's releases live on the fork's GitHub repo and carry a Windows
// installer asset (LosslessCut-Setup-<version>.exe, see installer.iss)
export async function fetchLatestRelease(): Promise<LatestRelease | undefined> {
  try {
    // Redirects to GitHub's "latest release" API (see websiteUrls.ts), which returns the latest published full release
    // (not drafts or prereleases): https://docs.github.com/en/rest/releases/releases#get-the-latest-release
    const response = await fetch(getAppLinkUrl('latest-release'), {
      headers: {
        accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json() as { tag_name: string, assets?: { name: string, browser_download_url: string }[] };

    const version = json.tag_name.replace(/^v?/, '');
    const installer = json.assets?.find((asset) => /^LosslessCut-Setup-.*\.exe$/.test(asset.name));
    return { tagName: json.tag_name, version, installerUrl: installer?.browser_download_url, installerName: installer?.name };
  } catch (err) {
    logger.error('Failed to check github version', err instanceof Error ? err.message : String(err));
    return undefined;
  }
}

export async function checkNewVersion() {
  try {
    const release = await fetchLatestRelease();
    if (release == null) return undefined;

    const newestVersion = release.version;

    const currentVersion = app.getVersion();
    // const currentVersion = '1.2.3';

    logger.info('Current version', currentVersion);
    logger.info('Newest version', newestVersion);

    if (semver.lt(currentVersion, newestVersion)) return newestVersion;
    return undefined;
  } catch (err) {
    logger.error('Failed to check github version', err instanceof Error ? err.message : String(err));
    return undefined;
  }
}
