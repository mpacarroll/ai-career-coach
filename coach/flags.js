// Feature flags for the static site. No network, no storage.
//
// A flag is OFF in production unless its default below says otherwise. Previews turn flags on:
// a local server (localhost, 127.0.0.1) or a Cloudflare Pages branch preview (*.pages.dev).
// Production (mpacarroll.github.io and any other host) cannot turn a flag on from the URL.
// Any host can force a flag off with ?flags=-name, which the e2e test uses to check the off state.

export const FLAG_DEFAULTS = Object.freeze({
  // Resume bullet rewriter and interview prep builder at /coach/ (hq#1732).
  coachBuilder: false,
});

const PREVIEW_HOSTS = [/^localhost$/i, /^127\.0\.0\.1$/, /^\[::1\]$/, /\.pages\.dev$/i];

export function isPreviewHost(hostname) {
  return PREVIEW_HOSTS.some(re => re.test(String(hostname || '')));
}

// loc is anything shaped like window.location: { hostname, search }.
export function flagOn(name, loc = {}) {
  if (!(name in FLAG_DEFAULTS)) return false;
  const forced = new URLSearchParams(loc.search || '').get('flags') || '';
  if (forced.split(',').map(s => s.trim()).includes(`-${name}`)) return false;
  if (FLAG_DEFAULTS[name]) return true;
  return isPreviewHost(loc.hostname);
}
