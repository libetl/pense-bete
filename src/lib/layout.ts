import { useWindowDimensions } from 'react-native';
import { IS_TV } from './tv';

/** Window width from which the tiles screen switches to the wide (desktop / tablet landscape) format. */
export const WIDE_MIN_WIDTH = 1280;

export type GridFormatName = 'mobile' | 'tv' | 'wide';

export type GridFormat = {
  name: GridFormatName;
  /** Number of tile columns. */
  cols: number;
  /** Height of every tile, in dp. */
  tileHeight: number;
  /** Space between tiles, in dp. */
  gap: number;
  /** Max width of the tiles screen content, in dp. */
  maxWidth: number;
};

/** The three predetermined grid formats: every tile has the same size within a format. */
export const GRID_FORMATS: Record<GridFormatName, GridFormat> = {
  mobile: { name: 'mobile', cols: 2, tileHeight: 168, gap: 10, maxWidth: 640 },
  // Google TV: two large columns, readable from the sofa
  tv: { name: 'tv', cols: 2, tileHeight: 250, gap: 18, maxWidth: 1100 },
  wide: { name: 'wide', cols: 4, tileHeight: 184, gap: 16, maxWidth: 1240 },
};

/** Picks the grid format for the current device and window width (updates on resize / rotation). */
export function useGridFormat(): GridFormat {
  const { width } = useWindowDimensions();
  if (IS_TV) return GRID_FORMATS.tv;
  return width >= WIDE_MIN_WIDTH ? GRID_FORMATS.wide : GRID_FORMATS.mobile;
}
