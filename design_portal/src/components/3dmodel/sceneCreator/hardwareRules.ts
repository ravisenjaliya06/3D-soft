/**
 * Hardware rules used by the 3D model and by the estimate / BOQ, so both count the same.
 * Sizes follow the common concealed-hinge and telescopic-channel guides (Hettich, Blum, Hafele).
 */

/** Hinges along the hinged edge of a door (mm). */
export function hingeCount(edgeLengthMm: number) {
  if (edgeLengthMm <= 900) return 2;
  if (edgeLengthMm <= 1600) return 3;
  if (edgeLengthMm <= 2000) return 4;
  return 5;
}

/** The hinged edge: height for side-hung doors, width for top or bottom hung (flap) doors. */
export function hingedEdge(
  dimensions: { width?: number; height?: number } | undefined,
  openDirection?: string
) {
  const sideHung = !openDirection || openDirection === 'left' || openDirection === 'right';
  return Number((sideHung ? dimensions?.height : dimensions?.width) ?? 0);
}

const CHANNEL_LENGTHS = [250, 300, 350, 400, 450, 500, 550, 600, 650];

/** Longest standard drawer channel that fits a drawer box of this depth (mm). */
export function channelLength(boxDepthMm: number) {
  const fit = CHANNEL_LENGTHS.filter((l) => l <= boxDepthMm + 10);
  return fit.length ? fit[fit.length - 1] : CHANNEL_LENGTHS[0];
}
