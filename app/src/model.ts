export type Session = {
  partial?: boolean;
  id: string;
  name: string;
  root: string;
  date: string;
  description: string;
  event: string;
  round: string;
  tags: string;
  gear: string;
  deep: boolean;
  updated: string;
  count: number;
};
export const states = ["未評価", "採用", "保留", "除外"];
export const raw = (ext: string) => ["ARW", "NEF", "CR3"].includes(ext);
export type Rating = {
  status: number;
  stars: number;
  color: string;
  tags: string;
  note: string;
};
export type Meta = {
  camera?: string;
  lens?: string;
  mm?: number;
  iso?: number;
  sec?: number;
  f?: number;
  time?: string;
  zone?: string;
  orientation?: number;
  width?: number;
  height?: number;
  kind?: string;
};
export type Photo = Rating &
  Meta & {
    id: string;
    sid: string;
    rel: string;
    name: string;
    ext: string;
    hash: string;
    size: number;
    mtime: number;
    error?: string;
    issue?: string;
    group?: string;
    manual?: boolean;
    rep?: boolean;
    pair?: string;
    link?: string;
    score?: number;
    dhash?: string;
    preview?: string;
  };
export const initialRating: Rating = {
  status: 0,
  stars: 0,
  color: "",
  tags: "",
  note: "",
};
export const filename = (rel: string) => rel.split("/").pop()!;
export function groups(photos: Photo[], threshold = 1) {
  const buckets = new Map<string, Photo[]>();
  const pairs = new Map<string, Photo[]>();
  for (const p of photos) {
    delete p.pair;
    if (!p.manual) {
      delete p.group;
      delete p.rep;
    }
    if (p.issue) continue;
    const key = p.rel.replace(/\.[^.]+$/, "").toLowerCase();
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key)!.push(p);
    if (!p.time || p.manual) continue;
    const cam = [p.camera, p.zone, p.time.includes(".")].join("|");
    if (!buckets.has(cam)) buckets.set(cam, []);
    buckets.get(cam)!.push(p);
  }
  for (const [key, list] of pairs)
    if (list.some((p) => raw(p.ext)) && list.some((p) => p.ext === "JPEG"))
      for (const p of list) if (raw(p.ext) || p.ext === "JPEG") p.pair = key;
  for (const list of buckets.values()) {
    list.sort(
      (a, b) => a.time!.localeCompare(b.time!) || a.rel.localeCompare(b.rel),
    );
    let chain: Photo[] = [];
    function flush() {
      if (new Set(chain.map((p) => p.link || p.pair || p.id)).size > 1)
        for (const p of chain) p.group = "t" + chain[0].id;
      chain = [];
    }
    for (const p of list) {
      if (
        chain.length &&
        Date.parse(p.time + "Z") - Date.parse(chain.at(-1)!.time + "Z") >
          threshold * 1000
      )
        flush();
      chain.push(p);
    }
    flush();
  }
}
export const ss = (v?: number) =>
  v ? (v < 1 ? "1/" + Math.round(1 / v) : v) + "秒" : "不明";
export const labels = [
  "前へ",
  "次へ",
  "一覧 / 単体",
  "比較",
  "採用",
  "保留",
  "除外",
  "未評価",
  "星なし",
  "★1",
  "★2",
  "★3",
  "★4",
  "★5",
  "Undo",
  "等倍",
  "戻る",
];
export const keys = [
  "arrowleft",
  "arrowright",
  "g",
  "c",
  "a",
  "s",
  "d",
  "u",
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "ctrl+z",
  " ",
  "escape",
];
export const defaults = {
  layout: "astryx",
  theme: "dark",
  limit: 2048,
  auto: true,
  sync: true,
  keys,
  threshold: 1,
};
export type Settings = typeof defaults;
export type Task = {
  scan?: {
    sid: string;
    token: string;
    added: Photo[];
    perMinute?: number;
    seconds?: number;
  };
  done: number;
  total: number;
  message: string;
};
export type Plan = {
  problems: string[];
  sub: string;
  files: { rel: string; size: number; hash?: string }[];
  root: string;
  dest: string[];
  free: number[];
  bytes: number;
  conflicts: string[];
  action: string;
};
