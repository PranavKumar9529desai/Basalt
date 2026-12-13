export const CARD_WIDTH = 240;
export const GRID_GAP = 20;
export const GRID_PADDING = 16;

export interface CardGridLayout {
  columnCount: number;
  cardWidth: number;
  cardHeight: number;
  rowStride: number;
  gridGap: number;
  gridPadding: number;
}

/**
 * Pure card-grid geometry derived solely from container width and card width,
 * independent of whether a folder contains subfolders or only notes.
 */
export function computeCardGridLayout(
  containerWidth: number,
  cardSize?: number,
): CardGridLayout {
  const targetWidth = cardSize && cardSize > 0 ? cardSize : CARD_WIDTH;
  const innerWidth = Math.max(targetWidth, containerWidth - GRID_PADDING * 2);
  const columnCount = Math.max(
    1,
    Math.floor((innerWidth + GRID_GAP) / (targetWidth + GRID_GAP)),
  );
  const cardWidth = Math.max(
    1,
    (innerWidth - GRID_GAP * (columnCount - 1)) / columnCount,
  );
  const cardHeight = Math.round((cardWidth * 6) / 5);
  return {
    columnCount,
    cardWidth,
    cardHeight,
    rowStride: cardHeight + GRID_GAP,
    gridGap: GRID_GAP,
    gridPadding: GRID_PADDING,
  };
}
