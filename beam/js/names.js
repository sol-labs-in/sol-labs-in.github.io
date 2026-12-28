// Port of core/Names.kt: names and kinds that come from outside, made harmless; and what may be sent.
import { Tuning } from './tuning.js';

const NAME_BYTES = 200;
const KIND_BYTES = 100;
const APP_ENDS = new Set(['apk', 'apks', 'apkm', 'xapk', 'aab']);
const HIDDEN = /[\p{Cc}\p{Cn}\p{Cs}\p{Co}\p{Zl}\p{Zp}\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C\uFEFF\u200B]/u;
const KIND = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
// What Kotlin calls white space (also the spaces that never break; not the byte order mark, which JS's trim takes).
const SPACE = /[\t-\r\u001C-\u001F \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/;

const utf8 = new TextEncoder();
const bytesOf = s => utf8.encode(s).length;

export function trim(s) {
  let from = 0, to = s.length;
  while (from < to && SPACE.test(s[from])) from++;
  while (to > from && SPACE.test(s[to - 1])) to--;
  return s.slice(from, to);
}

function cut(s, bytes) {
  let used = 0, i = 0;
  while (i < s.length) {
    const c = s.codePointAt(i);
    const n = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    if (used + n > bytes) break;
    used += n;
    i += c > 0xffff ? 2 : 1;
  }
  return s.slice(0, i);
}

export const Names = {
  NAME_BYTES,
  KIND_BYTES,

  /** A plain file name: no path, no control or direction tricks, no leading dot, not too long, never empty. */
  clean(name) {
    const last = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
    let kept = '';
    for (const ch of last) { // by code point
      if (HIDDEN.test(ch)) continue;
      kept += '<>:"|?*'.includes(ch) ? '_' : ch;
    }
    let s = trim(kept).replace(/^\.+/, '');
    let stop = s.length;
    while (stop > 0 && (s[stop - 1] === '.' || s[stop - 1] === ' ')) stop--;
    s = trim(s.slice(0, stop));
    if (s === '') return 'file';
    if (bytesOf(s) <= NAME_BYTES) return s;
    const dot = s.lastIndexOf('.');
    const end = dot > 0 && s.length - dot <= 16 ? s.slice(dot) : '';
    s = trim(cut(s.slice(0, s.length - end.length), NAME_BYTES - bytesOf(end)));
    return (s || 'file') + end;
  },

  /** A MIME type that looks like one, else "application/octet-stream". */
  kind(kind) {
    const s = trim(kind).toLowerCase();
    return s.length <= KIND_BYTES && KIND.test(s) ? s : 'application/octet-stream';
  },

  /** An app, which deserves a plain warning before it is opened. */
  isApp(name, kind) {
    const dot = name.lastIndexOf('.');
    const end = dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
    return APP_ENDS.has(end) || kind === 'application/vnd.android.package-archive';
  },

  /** Why a file of this size can't be sent ('EMPTY', 'TOO_BIG'); null if it can. */
  problem(size) {
    return size <= 0 ? 'EMPTY' : size > Tuning.MOST_BYTES ? 'TOO_BIG' : null;
  },
};
