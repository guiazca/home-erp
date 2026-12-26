/** The usual room left of the plot for the value labels, in viewBox units. */
const PAD_LEFT = 56;
/** Width of one character of an 11px tick label, and its gap to the axis. */
const TICK_CHAR_WIDTH = 6.5;
export const TICK_GAP = 6;

/** Where the plot starts: the axis moves right when a label is longer than the usual room for it. */
export const axisPadding = (labels: string[]) =>
  Math.max(PAD_LEFT, Math.max(0, ...labels.map((l) => l.length)) * TICK_CHAR_WIDTH + TICK_GAP);
