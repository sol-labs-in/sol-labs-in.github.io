// Port of core/Tuning.kt. EVERY NUMBER THAT TRADES SPEED AGAINST SOMETHING ELSE. The reasons stand in the app's file;
// the numbers must stay the same, or the page and the app stop understanding each other.
export const Tuning = Object.freeze({
  PIECE_BYTES: 472, BLOCK_PIECES: 1000, MOST_BYTES: 50_000_000, CARD_EVERY_MS: 500, OTHER_SENDER_AFTER_MS: 3000,
  RATES: Object.freeze([10, 20, 30]), MOST_BLIPS: 6, STEP_AT_LEAST: 1.2, FIRST_DOT_MM: 0.28, LEAST_DOT_MM: 0.11,
  QUIET_DOTS: 4, ROW_RISK: 0.6, MOST_CODES: 24, RATE_SPARE: 0.1, DRAWN_AHEAD: 4,
  GAZE_MARGIN: 0.5, GAZE_REMEMBERS: 12, GAZE_LOST_AFTER: 3, GAZE_WHOLE_EVERY: 20, GAZE_WHOLE_FROM: 0.6,
  CLOSER_AFTER: 8, CLOSER_EVERY: 6, CLOSER_BELOW: 0.36, CLOSER_NOISE: 0.1, CLOSER_SHOWN_MS: 1500,
  CORES_LEFT_FREE: 2, READERS_LEAST: 2, READERS_MOST: 6, FIND_MOST: 30,
  METHODS: Object.freeze([
    Object.freeze({ local: false, sharpen: 1.4, radius: 5, harder: true, broken: false }),
    Object.freeze({ local: false, sharpen: 1.4, radius: 2, harder: true, broken: false }),
    Object.freeze({ local: true, sharpen: 0, radius: 0, harder: false, broken: false }),
  ]),
  FINE_WAY: 1, TRIES: 2, EXPLORE_EVERY: 8, METHOD_LEARNS: 0.25, EXPECT_OVER: 12,
  ASK_FINER_ABOVE: 0.45, ASK_COARSER_BELOW: 0.25, JUDGE_MS: 1000, HOLD_TONGUE_MS: 600,
  TRY_MS: 1200, TRY_ENOUGH_MS: 700, DARK_MS: 400, GOOD_ENOUGH_TORN: 0.85,
  PIXELS_A_DOT: 2.1, PIXELS_A_DOT_MOST: 6.0, UNHEARD_MS: 3200, SAY_TIMES: 3, FULL_FOR_MS: 15_000,
  NEARER: 1.1, AGAIN_MS: 3_000, SECOND_TRY_MS: 10_000, PEEK_MS: 60_000, CLEAR_ENOUGH: 0.8,
  TORN_BELOW: 0.88, NO_SHIFT_MS: 12_000, CALM_MS: 6_000, SILENT_MS: 9_000, SILENT_STEP_MS: 3_000,
  BLIND_AFTER_MS: 2500, BLIND_EVERY_MS: 4000, DONE_TIMES: 4, DONE_APART_MS: 1300, DONE_HEARD: 2,
  SPEED_OVER_MS: 3000, SPEED_AFTER_MS: 1500, BLIND_ASKS: 2,
  // Only the page's (its reader is slower): a picture is halved before reading while a dot has this many camera pixels
  // or more, and after a halved picture brought fewer codes than expected, so many are read whole again.
  HALVE_FROM_PIXELS_A_DOT: 4, WHOLE_AFTER_A_MISS: 20,
});
