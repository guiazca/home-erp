/**
 * What the sessions list shows about a device (D-10): the browser and the system, as
 * short codes the screen translates. The user agent itself is never returned, since
 * it is more than the person needs to recognise their own devices.
 */
export type DeviceBrowser = 'chrome' | 'firefox' | 'edge' | 'safari' | 'other';
export type DeviceOs = 'windows' | 'macos' | 'android' | 'ios' | 'linux' | 'other';

export interface DeviceSummary {
  browser: DeviceBrowser;
  os: DeviceOs;
}

export function summarizeDevice(userAgent: string | null | undefined): DeviceSummary {
  const ua = userAgent ?? '';
  return { browser: browserOf(ua), os: osOf(ua) };
}

function browserOf(ua: string): DeviceBrowser {
  // Edge and Chrome both say "Chrome"; Chrome and Safari both say "Safari". Order matters.
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'edge';
  if (/Firefox\//.test(ua) || /FxiOS\//.test(ua)) return 'firefox';
  if (/Chrome\//.test(ua) || /CriOS\//.test(ua)) return 'chrome';
  if (/Safari\//.test(ua)) return 'safari';
  return 'other';
}

function osOf(ua: string): DeviceOs {
  // Android agents also say "Linux", and iPhone agents also say "Mac OS X": check the phones first.
  if (/Android/.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  if (/Windows/.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/.test(ua)) return 'macos';
  if (/Linux/.test(ua)) return 'linux';
  return 'other';
}
