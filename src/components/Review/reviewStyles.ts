// One type scale for the whole page: 14 card titles, 13 text, 12 secondary.
export const T = {
  title: { fontSize: 14, fontWeight: 600, lineHeight: 1.4 },
  text: { fontSize: 13, lineHeight: 1.5 },
  small: { fontSize: 12, lineHeight: 1.45 },
  label: { fontSize: 12, fontWeight: 600, lineHeight: 1.5 },
};

export const OUTCOME_LABEL: Record<string, string> = {
  accepted: "Accepted",
  edited: "Edited",
  rejected: "Rejected",
};

export const shortText = (t: string, max = 70) =>
  t.length > max ? t.slice(0, max - 1) + "…" : t;

export const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** The review's colours and buttons, light and dark. */
export const reviewStyles = (dark: boolean) => {
  // One faint neutral line for the dividers inside a panel, and a slightly
  // stronger one around a panel, so it does not blend into the page.
  const line = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)";
  const edge = dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.14)";
  const colors = {
    ok: dark ? "#8fd7ad" : "#2a8a5c",
    warn: dark ? "#e9bf6b" : "#8d5a0d",
    bad: dark ? "#e39b85" : "#b3401f",
  };
  const cardSx = {
    borderRadius: "12px",
    overflow: "hidden",
    border: `1px solid ${edge}`,
    bgcolor: dark ? "#1b1b1c" : "#fff",
  };
  // GitHub's buttons: a neutral face with a border for Edit and Undo, a
  // green or red fill with white text for the decisions.
  const gh = {
    face: dark ? "#21262d" : "#f6f8fa",
    faceHover: dark ? "#30363d" : "#f3f4f6",
    border: dark ? "#30363d" : "#d0d7de",
    green: dark ? "#238636" : "#2da44e",
    greenHover: dark ? "#2ea043" : "#2c974b",
    greenBorder: dark ? "rgba(240,246,252,0.1)" : "rgba(27,31,36,0.15)",
    red: dark ? "#da3633" : "#cf222e",
    redHover: dark ? "#b62324" : "#a40e26",
  };
  const buttonSx = {
    minWidth: 0,
    px: 2,
    py: 0.6,
    fontSize: 13,
    fontWeight: 500,
    lineHeight: 1.5,
    borderRadius: "6px",
    border: "1px solid",
  };
  const faceSx = (color?: string) => ({
    ...buttonSx,
    color: color || "text.primary",
    bgcolor: gh.face,
    borderColor: gh.border,
    "&:hover": { bgcolor: gh.faceHover, borderColor: gh.border },
  });
  const filledSx = (bg: string, hover: string) => ({
    ...buttonSx,
    color: "#fff",
    bgcolor: bg,
    borderColor: gh.greenBorder,
    "&:hover": { bgcolor: hover, borderColor: gh.greenBorder },
  });
  return { line, edge, colors, cardSx, gh, faceSx, filledSx };
};
