// Port of screen/Say.kt: what the screen says in numbers and kinds.
import { Names } from '../names.js';

const DOCUMENTS = new Set(['pdf', 'txt', 'doc', 'docx', 'odt', 'rtf', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'odp', 'md', 'srt']);
const ARCHIVES = new Set(['zip', 'rar', '7z', 'tar', 'gz']);
const PHOTOS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp', 'avif']);
const VIDEOS = new Set(['mp4', 'mov', 'mkv', 'webm', '3gp', 'avi']);
const SOUNDS = new Set(['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'flac', 'amr']);

/** One decimal, halves up as Java's formatter rounds them: from the shortest way of writing the number. */
function oneDecimal(x) {
  const [whole, part = ''] = String(x).split('.');
  let tenths = Number(whole) * 10 + Number(part[0] ?? 0) + (Number(part[1] ?? 0) >= 5 ? 1 : 0);
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

export const Say = {
  /** "2.1 MB": thousands, not 1024s. */
  size(bytes) {
    if (bytes < 1000) return `${bytes} B`;
    if (bytes < 999_500) return `${Math.floor((bytes + 500) / 1000)} KB`;
    return `${oneDecimal(bytes / 1_000_000)} MB`;
  },

  kind(name, type) {
    const dot = name.lastIndexOf('.');
    const end = dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
    if (Names.isApp(name, type)) return 'APP';
    if (type.startsWith('image/')) return 'PHOTO';
    if (type.startsWith('video/')) return 'VIDEO';
    if (type.startsWith('audio/')) return 'SOUND';
    if (type.startsWith('text/') || type === 'application/pdf' || DOCUMENTS.has(end)) return 'DOCUMENT';
    if (ARCHIVES.has(end)) return 'ARCHIVE';
    if (PHOTOS.has(end)) return 'PHOTO';
    if (VIDEOS.has(end)) return 'VIDEO';
    if (SOUNDS.has(end)) return 'SOUND';
    return 'FILE';
  },

  /** Time left, rounded so that it does not flicker: null = not known; else {almost} / {seconds} / {minutes}. */
  left(seconds) {
    if (seconds === null || Number.isNaN(seconds) || seconds > 3600) return null;
    if (seconds < 1.5) return { almost: true };
    if (seconds < 59.5) return { seconds: Math.round(seconds) };
    return { minutes: Math.ceil(seconds / 60 - 0.05) };
  },

  /** A speed in bits a second from [bytes] a second; null = not measured. */
  speed(bytes) {
    if (bytes === null || bytes <= 0) return null;
    const bits = bytes * 8;
    return bits < 999_500 ? `${Math.max(1, Math.round(bits / 1000))} Kbps` : `${oneDecimal(bits / 1_000_000)} Mbps`;
  },
};
