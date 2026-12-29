type Report = {
  name: string;
  condition: string;
  total: number;
  accepted: number;
  rows: { key: string; n: number; counts: number[] }[];
};
const esc = (s: unknown) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
export function chart(reports: Report[], metric: string, unit: string) {
  let y = 42;
  const parts: string[] = [];
  function label(x: number, s: unknown, size = 15) {
    parts.push(
      '<text x="' +
        x +
        '" y="' +
        y +
        '" font-size="' +
        size +
        '">' +
        esc(s) +
        "</text>",
    );
  }
  label(24, "KomaSort   /   " + metric + "   /   " + unit, 22);
  y += 30;
  label(
    24,
    new Date().toISOString() + "     青  全体に占める割合     緑  採用内の割合",
  );
  for (const report of reports) {
    y += 46;
    label(
      24,
      report.name +
        "   全体 " +
        report.total +
        " 件   採用 " +
        report.accepted +
        " 件",
      19,
    );
    y += 25;
    label(24, report.condition);
    for (const row of report.rows) {
      y += 44;
      label(24, String(row.key).slice(0, 28));
      const bar = (n: number, total: number, color: string) => {
        const fraction = Math.min(1, Math.max(0, n / total || 0));
        parts.push(
          '<rect x="440" y="' +
            (y - 10) +
            '" width="' +
            Math.round(470 * fraction) +
            '" height="10" fill="' +
            color +
            '"/>',
        );
        label(
          924,
          n + " 件  " + (total ? (100 * fraction).toFixed(1) + "%" : "—"),
        );
      };
      bar(row.n, report.total, "#3978ba");
      y += 20;
      bar(row.counts[1], report.accepted, "#118466");
    }
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="' +
    (y + 35) +
    '" font-family="sans-serif" fill="#122038"><rect width="100%" height="100%" fill="white"/>' +
    parts.join("") +
    "</svg>"
  );
}
