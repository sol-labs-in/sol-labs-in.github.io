// Port of screen/Layout.kt: where everything stands, for any window. CSS pixels stand for the app's dp. The y of a text
// is its baseline; the y of a button or a row is its middle.

export const DOT_COLUMNS = 32;
export const DOT_STEP = 12.56;
export const ROW_STEP = 12.6;
const DOT_EDGE = 9;
export const PILL_HALF = 27;
export const ROW_HALF = 32;
export const PERCENT_SIZE = 62;
export const PERCENT_HIGH = 45;

const area = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top, middleX: (left + right) / 2, middleY: (top + bottom) / 2 });
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Layout {
  constructor(width, height, left = 0, top = 0, right = 0, bottom = 0, text = 1) {
    const innerW = width - left - right;
    const innerH = height - top - bottom;
    this.width = width;
    this.height = height;
    this.text = text;
    /** Two columns: a tablet, a desktop, or a phone lying down. */
    const wide = this.wide = innerW > innerH && innerW >= 560;
    const low = !wide && innerH < 560;

    const dareX = this.dareX = left + innerW / 2;
    const dareY = this.dareY = height - bottom - 20;

    const column = this.column = Math.min(420, wide ? innerW / 2 - 56 : innerW - 56);
    const columnX = this.columnX = wide ? left + innerW * 3 / 4 : left + innerW / 2;
    const stage = this.stage = Math.min(560, wide ? innerW / 2 - 56 : innerW - 56);
    const stageX = this.stageX = wide ? left + innerW / 4 : left + innerW / 2;
    const middle = this.middle = top + innerH / 2;

    const dotStep = this.dotStep = ((wide ? innerW / 2 : innerW) - 2 * DOT_EDGE) / (DOT_COLUMNS - 1);
    const dotRowStep = this.dotRowStep = dotStep * ROW_STEP / DOT_STEP;
    const rowsBetween = (from, to, most) => clamp(Math.trunc((to - from) / dotRowStep), 0, most);

    // ---- the first screen
    this.logoX = stageX;
    const logoY = this.logoY = low ? top + 44 : top + Math.max(46, 84 - top) + 14 * (wide ? 0 : 1);
    this.cupX = wide ? left + 28 + 9.5 : columnX - column / 2 + 9.5;
    this.cupY = logoY - 27.5;
    const sendY = this.sendY = wide ? middle - 39 : dareY - (low ? 118 : 129);
    this.receiveFirstY = sendY + 66;
    const bothY = this.bothY = sendY - PILL_HALF - (wide ? 16 : clamp(innerH * 0.04, 12, 34));
    const underLogo = logoY + 38;
    const homeBottom = wide ? dareY - 24 : bothY - 18;
    const homeShrink = clamp((homeBottom - underLogo) / 440, 0, 1);
    const headStep = low ? 31 * text : 38 * text;
    const subStep = low ? 24 * text : 35 * text;
    this.head1Y = Math.max(underLogo + (low ? 28 : 32) * text, Math.min(underLogo + 88 * homeShrink, homeBottom - headStep - subStep - 8));
    this.head2Y = this.head1Y + headStep;
    const subY = this.subY = this.head2Y + subStep;
    this.showsBoth = wide || bothY - subY >= 17 * text;
    const from = subY + 14;
    const to = wide ? dareY - 24 : bothY - 24;
    this.homeDotsRows = rowsBetween(from, to, 7);
    this.homeDotsTop = this.homeDotsRows === 0 ? from : (from + to - this.homeDotsRows * dotRowStep) / 2;
    this.problemY = wide ? sendY - PILL_HALF - 24 : sendY - PILL_HALF - 16;

    // ---- the camera
    const cancelY = this.cancelY = dareY - 46;
    const frameTop = top + (wide ? 16 : 20);
    const hintGap = clamp(innerH * 0.09, 30, 56);
    // While the file comes: the numbers and a strip of the field hang from Cancel, the window gets all the rest.
    const buildDotsRows = this.buildDotsRows = wide
      ? rowsBetween(top + Math.max(76 * text, innerH * 0.2) + 54 * text + 24, cancelY - 26, 18) : low ? 0 : 4;
    this.percentY = wide ? top + Math.max(76 * text, innerH * 0.2)
      : cancelY - 54 * text - (buildDotsRows === 0 ? 22 : 50 + buildDotsRows * dotRowStep);
    this.lineY = this.percentY + 34 * text;
    this.speedY = this.lineY + 20 * text;
    this.buildDotsTop = this.speedY + 24;
    const windowMost = wide ? dareY - 30 - frameTop : Math.max(100, this.percentY - PERCENT_HIGH - (low ? 5 : 20) - frameTop);
    /**
     * The camera's window, [shape] = width by height of the camera's whole picture. One place and one size while it
     * looks and while the file comes: a window that moves makes people move.
     */
    this.window = shape => {
      const w = Math.min(stage, windowMost * shape);
      const h = w / shape;
      const y = frameTop + windowMost / 2;
      return area(stageX - w / 2, y - h / 2, stageX + w / 2, y + h / 2);
    };
    this.hintY = window => (wide ? middle - 64 : window.bottom + hintGap);

    // ---- arrived
    const underName = Math.max(dareY - 280, top + 172) + 55 * text;
    const receiveY = this.receiveY = wide ? middle + 46 : Math.max(dareY - 177, underName + PILL_HALF + 8);
    const noY = this.noY = wide ? receiveY + 70 : Math.max(dareY - 110, receiveY + PILL_HALF + 24);
    const saveY = this.saveY = wide ? middle - 74 : Math.max(dareY - 240, top + 150);
    this.shareY = saveY + 74;
    this.anotherY = wide ? this.shareY + 80 : dareY - 88;
    this.coffeeY = wide ? this.anotherY + 40 : dareY - 51;
    if (wide) {
      this.arrivedNameY = middle + 40;
      this.arrivedDotsRows = rowsBetween(top + 24, this.arrivedNameY - 52 * text, 11);
      this.arrivedDotsTop = this.arrivedNameY - 52 * text - this.arrivedDotsRows * dotRowStep;
    } else {
      // The field, the name and the line under it are one block, a little above the middle of what is free over Save.
      const floor = saveY - ROW_HALF;
      const gap = 91;
      this.arrivedDotsRows = rowsBetween(top + 12, floor - gap - 62 * text, 11);
      const block = this.arrivedDotsRows * dotRowStep + (this.arrivedDotsRows > 0 ? gap + 32 * text : 32 * text);
      this.arrivedDotsTop = top + Math.max(12, (floor - top - block) * 0.41);
      this.arrivedNameY = this.arrivedDotsRows > 0 ? this.arrivedDotsTop + this.arrivedDotsRows * dotRowStep + gap : Math.max(top + 40, floor - 62 * text);
    }
    this.arrivedSubY = this.arrivedNameY + 32 * text;
    this.arrivedWarnY = this.arrivedSubY + 24 * text;

    // ---- stopped by the other side
    this.stoppedX = dareX;
    this.stoppedY = wide ? middle - 40 : top + innerH * 0.41;
    this.stoppedSubY = this.stoppedY + 32 * text;
    this.doneY = wide ? middle + 70 : Math.min(noY, dareY - PILL_HALF - 24);

    // ---- sending: the codes as large as it goes
    const strip = this.strip = !wide || innerH >= 600;
    const words = strip ? 10 + 56 * text : Math.min(280, innerW * 0.34);
    this.codes = !strip ? area(left, top, left + innerW - words, top + innerH) : area(left, top, left + innerW, top + innerH - words);
    const end = height - bottom;
    this.stripLeft = left + 20;
    this.stripStopX = left + innerW - 42;
    this.stripY = end - words / 2;
    this.stripPercentY = this.stripY + PERCENT_HIGH / 2;
    this.stripRight = this.stripStopX - 40;
    this.sendingX = !strip ? left + innerW - words / 2 : left + innerW / 2;
    this.sendingWidth = !strip ? words - 24 : column;
    this.fileY = !strip ? middle - 76 * text : this.stripY - 4;
    this.sizeY = this.fileY + (strip ? 21 : 23) * text;
    this.heardY = middle + 6;
    this.heardLineY = this.heardY + 30 * text;
    this.quietY = middle - 10;
    this.stopY = !strip ? middle + 108 : this.stripY + 5;
    this.readyStopY = cancelY;
  }
}
