/** What a microphone track says of the three processings that should be off. */
export function processing(settings) {
  if (!settings) return 'processing: not told';
  const names = [['echoCancellation', 'echo cancel'], ['noiseSuppression', 'noise suppress'], ['autoGainControl', 'auto gain']];
  const on = names.filter(([k]) => settings[k] === true || (typeof settings[k] === 'string' && settings[k] !== 'none')).map(([, n]) => n);
  const unknown = names.filter(([k]) => settings[k] === undefined).map(([, n]) => n);
  return `${on.length ? `ON: ${on.join(', ')}` : 'processing off'}${unknown.length ? ` (not told: ${unknown.join(', ')})` : ''}`;
}
