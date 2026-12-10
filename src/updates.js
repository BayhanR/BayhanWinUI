// Updates from GitHub Releases without an installer: the app asks GitHub for the latest release, and
// when its tag is newer than the running version it downloads the release zip, unpacks it next to the
// temp folder and, on restart, apply-update.ps1 copies it over the app folder once the app has exited.
const REPO = "BayhanR/BayhanWinUI";
const ASSET = "BayhanWinUI-Windows-x64.zip";
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;

// "v0.1.10" → [0, 1, 10]; anything else → null
function parse(version) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(version || "").trim());
  return m ? m.slice(1).map(Number) : null;
}
// true when a is a later version than b
function newer(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
// the release's zip, or null for a draft, a pre-release, an older tag or one without the zip
function pick(release, current) {
  if (!release || release.draft || release.prerelease || !newer(release.tag_name, current)) return null;
  const asset = (release.assets || []).find(a => a && a.name === ASSET && /^https:\/\/github\.com\//.test(a.browser_download_url || ""));
  return asset ? { version: parse(release.tag_name).join("."), url: asset.browser_download_url, size: asset.size || 0, notes: String(release.body || "").slice(0, 400) } : null;
}

module.exports = { LATEST, ASSET, parse, newer, pick };
