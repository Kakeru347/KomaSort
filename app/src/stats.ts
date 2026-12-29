import { states, raw, ss, type Photo } from "./model";
export const metrics = [
  "焦点距離",
  "カメラ",
  "レンズ",
  "ISO",
  "露光時間",
  "絞り",
  "向き",
  "評価",
  "撮影日",
];
export function stats(
  list: Photo[],
  metric: number,
  step: number,
  unit: number,
) {
  const seen = new Map<string, Photo>();
  for (const p of list) {
    const k =
      (unit === 2 && p.group) || (unit === 1 && (p.link || p.pair)) || p.id;
    const prior = seen.get(k);
    if (
      !prior ||
      (unit === 1 && raw(p.ext) && !raw(prior.ext)) ||
      (unit === 2 && p.rep)
    )
      seen.set(k, p);
  }
  const items = Array.from(seen.values());
  const bins = new Map<string, number[]>();
  let accepted = 0,
    rated = 0;
  for (const p of items) {
    const start = Math.floor((p.mm || 0) / step) * step;
    const key = String(
      [
        p.mm ? start + "–" + (start + step) + " mm" : null,
        p.camera,
        p.lens,
        p.iso ? "ISO " + p.iso : null,
        ss(p.sec),
        p.f ? "F" + p.f : null,
        p.width && p.height
          ? p.width === p.height
            ? "正方形"
            : p.width > p.height
              ? "横位置"
              : "縦位置"
          : null,
        states[p.status],
        p.time?.slice(0, 10),
      ][metric] || "不明",
    );
    const row = bins.get(key) || [0, 0, 0, 0];
    row[p.status]++;
    bins.set(key, row);
    if (p.status) rated++;
    if (p.status === 1) accepted++;
  }
  const rows = Array.from(bins, ([key, counts]) => ({
    key,
    counts,
    n: counts.reduce((a, b) => a + b, 0),
  })).sort((a, b) => a.key.localeCompare(b.key, "ja", { numeric: true }));
  return { rows, total: items.length, accepted, rated };
}
export function matches(
  p: Photo,
  query: string,
  status: number,
  stars: number,
  ext: string,
  from: string,
  to: string,
  color: string,
  folder: string,
) {
  return (
    (status < 0 || p.status === status) &&
    (stars < 0 || p.stars === stars) &&
    (!ext || p.ext === ext) &&
    (!color || p.color === color) &&
    (!folder || p.rel.startsWith(folder)) &&
    (!from || (!!p.time && p.time >= from)) &&
    (!to || (!!p.time && p.time <= to + "Z")) &&
    (!query ||
      [p.name, p.tags, p.note, p.camera, p.lens]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()))
  );
}
