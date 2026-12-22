export type CompassAxis = "left" | "right" | "top" | "bottom";

export type CompassSatellite = {
  id: string;
  axis: CompassAxis;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type CompassCenter = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type CompassEdge = {
  axis: CompassAxis;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  horiz: boolean;
};

export type CompassOverflow = {
  axis: CompassAxis;
  total: number;
  shown: number;
};

/** The heading of one side ("Specializations (73)"), centered on x, y. */
export type CompassLabel = {
  axis: CompassAxis;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type CompassLayout = {
  center: CompassCenter;
  satellites: CompassSatellite[];
  edges: CompassEdge[];
  labels: CompassLabel[];
  overflow: CompassOverflow[];
  effectiveL1X: number;
  effectiveL1Y: number;
};

export type CompassInput = {
  centerId: string;
  leftIds: string[];
  rightIds: string[];
  topIds: string[];
  bottomIds: string[];
};

export const COMPASS = {
  CW: 230,
  CH: 76,
  N1W: 190,
  N1H: 42,
  L1X: 270,
  L1Y: 150,
  // Seven boxes a side keep the compass at full size in its usual 540px
  // panel, even with the node page's sticky title over its top; the side's
  // heading opens the full list.
  MAX_LR: 7,
  MAX_TB: 6,
  GAP: 14,
  /** Space between two boxes stacked in a side column. */
  ROW_GAP: 10,
  /** Space between a top/bottom row and its heading's center. */
  LABEL_PAD: 26,
  LABEL_W: 260,
  LABEL_H: 40,
  /** Space between a side column and the heading above it. */
  LABEL_GAP: 6,
} as const;

const colH = (n: number) =>
  n > 0 ? n * COMPASS.N1H + (n - 1) * COMPASS.ROW_GAP : 0;

const rowHalfW = (n: number) =>
  n > 0 ? (n * (COMPASS.N1W + 10) - 10) / 2 : 0;

export function computeCompassLayout(input: CompassInput): CompassLayout {
  const shownLeft = input.leftIds.slice(0, COMPASS.MAX_LR);
  const shownRight = input.rightIds.slice(0, COMPASS.MAX_LR);
  const shownTop = input.topIds.slice(0, COMPASS.MAX_TB);
  const shownBottom = input.bottomIds.slice(0, COMPASS.MAX_TB);

  const overflow: CompassOverflow[] = [];
  const recordOverflow = (
    axis: CompassAxis,
    ids: string[],
    shown: string[],
  ) => {
    if (ids.length > shown.length) {
      overflow.push({ axis, total: ids.length, shown: shown.length });
    }
  };
  recordOverflow("left", input.leftIds, shownLeft);
  recordOverflow("right", input.rightIds, shownRight);
  recordOverflow("top", input.topIds, shownTop);
  recordOverflow("bottom", input.bottomIds, shownBottom);

  // The side columns are centered on the center node, each with its heading
  // just above it. Two non-overlap constraints (axis-aligned rectangles):
  //
  // 1. The top and bottom rows must clear the side columns vertically, the
  //    top row also clearing the side headings. Otherwise a tall column
  //    would pass through the band where the rows sit.
  // 2. The side columns and their headings must clear the top and bottom
  //    rows horizontally, for the same reason.
  //
  // We push the rows and columns out just enough to satisfy each.
  const sideColH = Math.max(colH(shownLeft.length), colH(shownRight.length));
  const sideHeadingH =
    shownLeft.length || shownRight.length
      ? COMPASS.LABEL_GAP + COMPASS.LABEL_H
      : 0;
  const tbHalfW = Math.max(
    rowHalfW(shownTop.length),
    rowHalfW(shownBottom.length),
  );

  const topL1Y = Math.max(
    COMPASS.L1Y,
    sideColH / 2 + sideHeadingH + COMPASS.N1H / 2 + COMPASS.GAP,
  );
  const bottomL1Y = Math.max(
    COMPASS.L1Y,
    sideColH / 2 + COMPASS.N1H / 2 + COMPASS.GAP,
  );
  const sideHalfW = Math.max(COMPASS.N1W, COMPASS.LABEL_W) / 2;
  const effectiveL1X = Math.max(
    COMPASS.L1X,
    // A row's edge, then the gap, then half a column (or its wider heading).
    tbHalfW ? tbHalfW + sideHalfW + COMPASS.GAP : 0,
  );
  const effectiveL1Y = Math.max(topL1Y, bottomL1Y);

  const center: CompassCenter = {
    id: input.centerId,
    x: 0,
    y: 0,
    w: COMPASS.CW,
    h: COMPASS.CH,
  };
  const satellites: CompassSatellite[] = [];
  const edges: CompassEdge[] = [];
  const labels: CompassLabel[] = [];

  const layoutLR = (shown: string[], axis: "left" | "right") => {
    if (!shown.length) return;
    const sign = axis === "left" ? -1 : 1;
    const totalH = colH(shown.length);
    let y = -totalH / 2;
    for (const id of shown) {
      const cy = y + COMPASS.N1H / 2;
      satellites.push({
        id,
        axis,
        x: sign * effectiveL1X,
        y: cy,
        w: COMPASS.N1W,
        h: COMPASS.N1H,
      });
      edges.push({
        axis,
        x1: (sign * COMPASS.CW) / 2,
        y1: 0,
        x2: sign * (effectiveL1X - COMPASS.N1W / 2),
        y2: cy,
        horiz: true,
      });
      y += COMPASS.N1H + COMPASS.ROW_GAP;
    }
    labels.push({
      axis,
      x: sign * effectiveL1X,
      y: -totalH / 2 - COMPASS.LABEL_GAP - COMPASS.LABEL_H / 2,
      w: COMPASS.LABEL_W,
      h: COMPASS.LABEL_H,
    });
  };

  const layoutTB = (shown: string[], axis: "top" | "bottom") => {
    if (!shown.length) return;
    const sign = axis === "top" ? -1 : 1;
    const l1y = axis === "top" ? topL1Y : bottomL1Y;
    const totalW = shown.length * (COMPASS.N1W + 10) - 10;
    shown.forEach((id, i) => {
      const cx = -totalW / 2 + i * (COMPASS.N1W + 10) + COMPASS.N1W / 2;
      satellites.push({
        id,
        axis,
        x: cx,
        y: sign * l1y,
        w: COMPASS.N1W,
        h: COMPASS.N1H,
      });
      edges.push({
        axis,
        x1: 0,
        y1: (sign * COMPASS.CH) / 2,
        x2: cx,
        y2: sign * (l1y - COMPASS.N1H / 2),
        horiz: false,
      });
    });
    labels.push({
      axis,
      x: 0,
      y: sign * (l1y + COMPASS.N1H / 2 + COMPASS.LABEL_PAD),
      w: COMPASS.LABEL_W,
      h: COMPASS.LABEL_H,
    });
  };

  layoutLR(shownLeft, "left");
  layoutLR(shownRight, "right");
  layoutTB(shownTop, "top");
  layoutTB(shownBottom, "bottom");

  return {
    center,
    satellites,
    edges,
    labels,
    overflow,
    effectiveL1X,
    effectiveL1Y,
  };
}
