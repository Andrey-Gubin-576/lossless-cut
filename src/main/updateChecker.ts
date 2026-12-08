// eslint-disable-next-line import-js/no-extraneous-dependencies
import electron from 'electron';
import semver from 'semver';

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
    // This fork's releases live on this fork's GitHub repo. Fetch the API directly (do NOT go through the
    // losslesscut.app/go/latest-release redirect, which points at the upstream mifi repo).
    // The "latest release" endpoint returns the latest published full release (not drafts or prereleases):
    // https://docs.github.com/en/rest/releases/releases#get-the-latest-release
    // AbortSignal prevents a hung connection from stalling the startup update check
    const response = await fetch('https://api.github.com/repos/Andrey-Gubin-576/lossless-cut/releases/latest', {
      headers: {
        accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(15_000),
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

export async function checkNewVersion(): Promise<string | null | undefined> {
  try {
    const release = await fetchLatestRelease();
    // Request failed (see fetchLatestRelease) — return null so a manual check can show an error instead of "up to date"
    if (release == null) return null;

    const newestVersion = release.version;

    const currentVersion = app.getVersion();
    // const currentVersion = '1.2.3';

    logger.info('Current version', currentVersion);
    logger.info('Newest version', newestVersion);

    // Release tags may carry a suffix (e.g. v3.70.2-gubin-edition), which is not valid semver and would make semver.lt throw;
    // compare using the leading semver-looking part of the tag instead
    const newestSemver = semver.coerce(newestVersion)?.version;
    if (newestSemver == null) return undefined;

    if (semver.lt(currentVersion, newestSemver)) return newestVersion;
    return undefined;
  } catch (err) {
    logger.error('Failed to check github version', err instanceof Error ? err.message : String(err));
    return null;
  }
}
