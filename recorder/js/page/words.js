// Every word on the screen, from the app's res/values. The page says "device" where the app says "phone".

export const WORDS = Object.freeze({
  app_name: 'SOL Recorder', for_what: 'for', for_name: 'RECORDING', dare: 'On-device artificial intelligence.',
  promise_one: 'Record anywhere.', promise_two: 'Sound like a studio.',
  record: 'Record', recording: 'Recording', import_any: 'Import a recording or video',
  stop_before: 'Tap', stop_after: 'to stop.', stop_spoken: 'Tap SOL to stop', listening: 'Listening only on your device.',
  network: 'A neural network is cleaning your voice', cancel: 'Cancel',
  almost: 'Almost there', under_a_minute: 'Less than a minute left', one_minute: 'About 1 minute left',
  before: 'Before', after: 'After', back: 'Back', play: 'Play', pause: 'Pause', share: 'Share', rename: 'Rename', delete: 'Delete',
  save: 'Save', save_clean: 'Your voice, just clean', save_original: 'The original recording',
  save_video: 'Save video', video_about: 'Bit-identical picture, clean voice', saving: 'Saving', saved: 'Saved',
  new_recording: 'New recording', today: 'Today', yesterday: 'Yesterday',
  getting_ready: 'Getting it ready', delete_title: 'Delete {}?', delete_about: 'It can’t be brought back.', keep: 'Keep it',
  rename_done: 'Save name', not_now: 'Not now', name: 'Name',
  licences: 'Licences', made_with: 'Made with', close: 'Close', version: 'Version',
  coffee: 'Buy me a coffee', coffee_about: 'This app is free and stays free.\nOnly if you feel like it.', coffee_amount: 'Amount in rupees',
  coffee_less: 'Less', coffee_more: 'More', coffee_pay: 'Pay with UPI', coffee_not_now: 'Not now', coffee_note: 'Coffee', rupee: '₹',
  no_sound: 'There is no sound in this file.', cannot_read: 'This file can’t be read.', no_space: 'There is not enough space on this device.',
  no_memory: 'This device ran out of memory.', stopped: 'The work stopped. Please try again.',
  no_microphone: 'Without the microphone, only Import works.', microphone_busy: 'The microphone is busy. Please try again.',
  not_saved: 'The file could not be saved.',
  noises: ['Traffic outside.', 'The ceiling fan.', 'Pressure cooker.', 'Wind.', 'The AC.', 'Someone’s TV.', 'Street dogs.'],
  just_voice: 'Just your voice.',
  // only on the page
  kept: 'Kept in this browser, on this device only.',
  too_big: 'This file is too long for this browser.',
  no_video: 'The picture of this video can’t be rebuilt here.',
  video_again: 'To save the video, import it again.',
  unable: 'This browser can’t do it. Please try a newer one.',
  install: 'Install SOL Recorder', add_home_how: 'Tap the Share button of your browser,\nthen “Add to Home Screen”.', done: 'Done',
  coffee_scan: 'Scan with any UPI app',
});

export const word = id => WORDS[id];
export const numbered = n => `Recording ${n}`;
export const minutesLeft = n => `About ${n} minutes left`;

export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const two = n => String(n).padStart(2, '0');
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Today, 0:42", "Yesterday, 24:10", "23 Dec, 48:02"
export function about(began, seconds, now = Date.now()) {
  const then = new Date(began), today = new Date(now);
  const same = d => d.getFullYear() === then.getFullYear() && d.getMonth() === then.getMonth() && d.getDate() === then.getDate();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const day = same(today) ? WORDS.today : same(yesterday) ? WORDS.yesterday
    : `${then.getDate()} ${MONTHS[then.getMonth()]}${then.getFullYear() === today.getFullYear() ? '' : ` ${then.getFullYear()}`}`;
  return seconds > 0 ? `${day}, ${clock(seconds)}` : day;
}
