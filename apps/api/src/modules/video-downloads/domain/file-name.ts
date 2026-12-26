/** Produces a file name that is safe on common filesystems, from an untrusted title. */

const MAX_LENGTH = 120;
const FALLBACK = 'download';
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** Removes trailing spaces and dots from the base name, so no dot ends it right before the extension. */
function trimBaseEdges(base: string): string {
  return base.replace(/[\s.]+$/, '');
}

export function sanitizeFileName(raw: string): string {
  // Control characters, path separators and characters reserved by common filesystems.
  // eslint-disable-next-line no-control-regex
  let name = raw.replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, '_').replace(/\.\.+/g, '.');
  name = name.trim().replace(/^[._\s]+/, '');
  if (name === '') return FALLBACK;

  const dot = name.lastIndexOf('.');
  const hasExt = dot > 0 && dot < name.length - 1 && name.length - dot <= 10;
  const ext = hasExt ? name.slice(dot) : '';
  let base = hasExt ? name.slice(0, dot) : name;
  base = trimBaseEdges(base);
  if (base === '') return FALLBACK;
  if (WINDOWS_RESERVED.test(base)) base = `_${base}`;

  const full = `${base}${ext}`;
  if (full.length <= MAX_LENGTH) return full;
  // Cutting can leave a trailing dot or space in the base, so the edges are cleaned again after the cut.
  const truncated = trimBaseEdges(base.slice(0, MAX_LENGTH - ext.length));
  if (truncated === '') return FALLBACK;
  return `${truncated}${ext}`;
}
