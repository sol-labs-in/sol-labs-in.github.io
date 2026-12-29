// Port of the app's Layout.kt and HearLayout.kt: where everything sits, for any window. CSS pixels stand for dp. The y
// of a text is its baseline; the y of a button or a row is its middle.
import { clamp, mix } from './shapes.js';

export const BUTTON_RADIUS = 27;
export const LINE_RADIUS = 1.25;
export const ROW_STEP = 74;
export const ROW_HEIGHT_HALF = 32;
export const SWITCH_WIDTH = 196;
export const SWITCH_HEIGHT = 38;
export const DARE_GAP = 36;
const DARE_HEIGHT = 10;
const DARE_FROM_BAR = 20;
export const ROUND = 21; // half of a round button in the corner

export class Layout {
  constructor(width, height, left = 0, top = 0, right = 0, bottom = 0) {
    this.width = width;
    this.height = height;
    const landscape = this.landscape = width > height && width - left - right >= 560;
    this.switchY = top + Math.max(24, 40 - top);
    this.dareX = left + (width - left - right) / 2;
    this.dareY = height - bottom - DARE_FROM_BAR;
    this.lowest = this.dareY - DARE_HEIGHT - DARE_GAP;
    const inner = height - top - bottom;
    const roomy = landscape && inner > 470; // the column stands in the middle, far above the line
    let base, k;
    if (landscape) {
      const half = (width - left - right) / 2;
      this.stageX = left + half / 2;
      this.stageWidth = Math.min(560, half - 40);
      this.columnX = left + half + half / 2;
      this.columnWidth = Math.min(420, half - 56);
      k = Math.min(1, (inner - 66) / 329);
      base = roomy ? top + inner / 2 + 200 : this.lowest + 39 * k;
      this.stageTop = top;
      this.stageBottom = this.dareY - 14;
      this.stageY = top + inner * 0.5;
    } else {
      this.columnX = left + (width - left - right) / 2;
      this.columnWidth = Math.min(420, width - left - right - 56);
      this.stageX = this.columnX;
      this.stageWidth = Math.min(560, width - left - right) - 52;
      // on a very low window the lower block gives way before the text does
      k = Math.min(1, (inner - 20) / 560);
      base = this.lowest + 39 * k;
      this.stageTop = top;
      this.stageBottom = base - 343 * k;
      this.stageY = top + (this.stageBottom - top) * 0.6;
    }
    this.logoX = this.stageX;
    this.reach = landscape ? (this.stageBottom - this.stageTop) / 2 : 222 * (this.stageBottom - this.stageTop) / 477;
    this.numberY = base - 228 * k;
    this.leftY = base - 194 * k;
    this.buttonY = base - 101 * k;
    this.smallY = base - 39 * k;
    this.startY = roomy ? this.buttonY - 60 : this.lowest - 5.5 - 63 * k;
    this.previewY = landscape ? this.stageBottom - 40 : this.startY - 155 * k;
    this.checkY = this.startY + 63 * k;
    this.offerY = roomy ? this.checkY + 42 : this.lowest + 23;
    this.rowHalf = Math.min(ROW_HEIGHT_HALF, (ROW_STEP * k - 5) / 2);
    this.openHigh = landscape ? this.stageBottom - 90 : this.previewY - 60 * k;
    this.squeeze = k;
    this.soloX = landscape ? left + (width - left - right) / 2 : this.columnX;
    this.listenY = this.lowest;
    this.timerY = landscape ? Math.min(top + inner * 0.72, top + inner * 0.36 + 242, this.listenY - 58) : base - 260 * k;
    this.sunY = landscape ? Math.min(top + inner * 0.36, (top + this.timerY - 34) / 2) : top + (this.timerY - top) * 0.568;
    this.logoY = top + Math.max(46, 84 - top) + (landscape ? 0 : 14);
    this.underLogo = this.logoY + 81;
    // coffee and install: round buttons beside the logo, their outer edges on the column's (as in SOL Beam)
    const edge = landscape ? 28 : this.columnX - this.columnWidth / 2;
    this.cupY = this.logoY - 27.5;
    this.cupX = edge + ROUND;
    this.installX = width - (landscape ? 28 : width - this.columnX - this.columnWidth / 2) - ROUND;
  }

  // centre of row n of `rows`, counted from the top; the last one sits where the button was
  rowY(n, rows) { return this.buttonY - ROW_STEP * this.squeeze * (rows - 1 - n); }

  // how visible a row of text at y is: bright in the middle, gone at the edges
  mask(y, middle, bottom, top = -99) {
    const d = Math.abs(y - middle);
    const near = 0.16 + 0.84 * Math.exp(-((d / 37) ** 2));
    return near * clamp((this.reach - d) / 70) * clamp((bottom - y) / 60) * clamp((y - top) / 50);
  }
}

export const TOOL_ICON = 23;
export const TOOL_WORDS = 32;
// switch to line, to the times, to the button, the button, to the name, to the date, to the icons, icons with words, to the rows
const FILM = [100, 54, 50, 68, 70, 32, 38, 44, 52];
const LEAST = [24, 28, 9, 44, 31, 21, 12, 44, 11];

// Heights of "Hear the difference", between the switch and whatever stands below.
export function hearLayout(l, rows) {
  const from = l.switchY + SWITCH_HEIGHT / 2;
  const to = l.landscape ? l.stageBottom - 4 : l.rowY(0, rows) - l.rowHalf;
  const parts = l.landscape ? FILM.length - 1 : FILM.length;
  const sum = list => list.slice(0, parts).reduce((a, b) => a + b, 0);
  const film = sum(FILM), least = sum(LEAST);
  const q = clamp((to - from - least) / (film - least));
  const more = l.landscape ? 1 : Math.max(1, (to - from) / film);
  const part = n => mix(LEAST[n], FILM[n], q) * more;
  const spare = l.landscape ? Math.max(0, to - from - film) * 0.4 : 0;
  const lineY = from + spare + part(0);
  const timesY = lineY + part(1);
  const playRadius = mix(LEAST[3], FILM[3], q) / 2;
  const playY = timesY + part(2) + part(3) / 2;
  const nameY = playY + part(3) / 2 + part(4);
  const aboutY = nameY + part(5);
  return { lineY, timesY, playRadius, playY, nameY, aboutY, toolY: aboutY + part(6) + TOOL_ICON / 2, nameScale: mix(0.74, 1, q), dust: mix(15, 31, q) };
}
