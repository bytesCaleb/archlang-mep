// Turn a plan into a services sheet: the plan greyed back, with generated statements added.

// A services sheet keeps the walls, doors, windows and fixtures, greyed back so the
// services read first, and drops the room dimensions and schedules that would crowd it.
export const FADED = {
  wallStroke: "#7c7c7c",
  pocheBase: "#efedea",
  pocheHatch: "#d6d2cc",
  roomFill: "#ffffff",
  roomLabel: "#555555",
  areaLabel: "#a3a3a3",
  furnitureStroke: "#cfcac2",
  furnitureFill: "#fbfaf8",
  furnitureLabel: "#c4bfb7",
  doorLeaf: "#9a9a9a",
  windowPane: "#9fb6cf",
  outdoorStroke: "#c9c4ba",
};

export function sheetSource(src, statements, number) {
  let s = src
    .replace(/^\s*dims auto.*$/gm, "")
    .replace(/^\s*schedule rooms.*$/gm, "")
    .replace(/^\s*legend.*$/gm, "");
  if (!/^\s*theme\b/m.test(s)) {
    const theme = "  theme { " + Object.entries(FADED).map(([k, v]) => k + ": " + JSON.stringify(v)).join(" ") + " }";
    s = s.replace(/^(\s*units\s+mm\s*)$/m, (m) => m + "\n" + theme);
  }
  s = s.replace(/project\s+"([^"]*)"/, (m) => m + " number " + JSON.stringify(number));
  const body = statements.map((x) => "  " + x).join("\n");
  return s.replace(/\n}\s*$/, "\n\n  # ---- services (generated, preliminary) ----\n" + body + "\n}\n");
}
