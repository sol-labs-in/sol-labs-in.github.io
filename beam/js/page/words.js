// Every word on the screen, from the app's res/values/words.xml. The page says "device" where the app says "phone"
// (Yuva, 28 Dec: the page runs on computers too).
import { Say } from '../screen/say.js';

export const WORDS = Object.freeze({
  app_name: 'SOL Beam', beam_word: 'BEAM', dare: 'On-device artificial intelligence.',
  head_one: 'Send anything.', head_two: 'Without the internet.', head_sub: 'No Wi-Fi. No Bluetooth.', both_phones: 'SOL Beam on both devices.',
  send_file: 'Send a file', receive: 'Receive',
  preparing: 'Getting it ready', keep_in_view: 'Keep it in view until the other device says it has arrived.',
  stop: 'Stop', sent: 'Arrived', send_again: 'Send again', send_another: 'Send another file', almost: 'almost there',
  fill_frame: 'Fill the frame with the codes', hold_there: 'Hold it there', closer: 'Move closer', other_camera: 'Other camera',
  camera_window: 'Camera', cancel: 'Cancel',
  kind_PHOTO: 'Photo', kind_VIDEO: 'Video', kind_SOUND: 'Sound', kind_DOCUMENT: 'Document', kind_APP: 'App', kind_ARCHIVE: 'Zip file', kind_FILE: 'File',
  app_warning: 'This is an app. Open it only if you trust who sent it.',
  stopped_title: 'The other device stopped', unsent_title: 'Stopped on the other device', done: 'Done',
  save: 'Save', save_about: 'To your downloads', saving: 'Saving', saved: 'Saved to your downloads', share: 'Share', share_about: 'Send it on',
  receive_another: 'Receive another', leave_title: 'Leave without saving?', leave_about: 'The file that arrived will be gone.',
  leave_save: 'Save it', leave_go: 'Leave', leave_stay: 'Stay',
  trouble_EMPTY: 'That file is empty.', trouble_TOO_BIG: 'SOL Beam carries files up to 50 MB.', trouble_CANNOT_READ: 'That file can’t be read.',
  trouble_NO_MEMORY: 'This device ran out of memory.',
  trouble_NO_CAMERA: 'This device has no camera.',
  trouble_CAMERA_REFUSED: 'To receive, SOL Beam needs the camera. Tap here to allow it.',
  trouble_CAMERA_BUSY: 'Another app is using the camera.',
  trouble_NOT_SAVED: 'The file could not be saved.', trouble_BROKEN: 'It didn’t arrive whole. Please try again.',
  trouble_UNABLE: 'This browser can’t do it. Please try a newer one.', // only on the page
  licences: 'Licences', made_with: 'Made with', close: 'Close', version: 'Version',
  coffee: 'Buy me a coffee', coffee_about: 'This app is free and stays free.\nOnly if you feel like it.', coffee_amount: 'Amount in rupees',
  coffee_less: 'Less', coffee_more: 'More', coffee_pay: 'Pay with UPI', coffee_not_now: 'Not now', coffee_note: 'Coffee', rupee: '₹',
  install: 'Install SOL Beam', // only on the page, and the next two
  add_home_how: 'Tap the Share button of your browser,\nthen “Add to Home Screen”.', coffee_scan: 'Scan with any UPI app',
});

export const word = id => WORDS[id];
export const sizeInView = size => `${Say.size(size)}. Keep it in view.`;
export const percentWords = p => `${p} %`;
export const sentAbout = (name, size) => `${name}, ${Say.size(size)}`;
export const exactCopy = size => `${Say.size(size)}, exact copy`;
export const stoppedAbout = name => `${name} was not received. Nothing was saved.`;
export const unsentAbout = name => `${name} was not sent.`;

/** The time left on its own; null = not known. [left] as Say.left gives it. */
export function leftWords(left) {
  if (!left) return null;
  if (left.almost) return WORDS.almost;
  if (left.seconds !== undefined) return left.seconds === 1 ? '1 second left' : `${left.seconds} seconds left`;
  return left.minutes === 1 ? 'about 1 minute left' : `about ${left.minutes} minutes left`;
}

/** "name, N seconds left", the same words on both sides. */
export function nameAndLeft(name, left) {
  if (!left) return name;
  if (left.almost) return `${name}, almost there`;
  return `${name}, ${leftWords(left)}`;
}
