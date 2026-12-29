import {
  useState,
  useEffect,
  useRef,
  useLayoutEffect,
  type RefObject,
} from "react";
import { ImageOff, Check, LoaderCircle } from "./icons";
import { api } from "./api";
import { type Photo, states, ss } from "./model";
export function useSize(ref: RefObject<HTMLDivElement | null>) {
  const [size, set] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!ref.current) return;
    // Measure on mount as well: the first observer delivery can be deferred
    // while an Electron window is hidden or being restored.
    const { width, height } = ref.current.getBoundingClientRect();
    set({ w: width, h: height });
    const observer = new ResizeObserver((entries) => {
      const box = entries[0].contentRect;
      set({ w: box.width, h: box.height });
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
// Keep a small set of recently viewed sources alive across frame remounts.
// Object URLs avoid passing a multi-megabyte data URL to React on each zoom.
const recent = new Map<string, { url: string; bytes: number }>();
let reserved = 0;
export function forgetFrames() {
  for (const entry of recent.values()) URL.revokeObjectURL(entry.url);
  recent.clear();
  reserved = 0;
}
function remember(key: string, src: string) {
  const prev = recent.get(key);
  if (prev) return prev.url;
  const bytes = Uint8Array.fromBase64(src.slice(src.indexOf(",") + 1));
  if (bytes.byteLength > 32 * 1048576) return src;
  const url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
  recent.set(key, { url, bytes: bytes.byteLength });
  reserved += bytes.byteLength;
  for (const [k, v] of recent) {
    if (recent.size <= 6 && reserved <= 64 * 1048576) break;
    URL.revokeObjectURL(v.url);
    reserved -= v.bytes;
    recent.delete(k);
  }
  return url;
}
function useImage(p: Photo, full: boolean, epoch: number) {
  const [result, set] = useState({ key: "", src: "" });
  const key = [p.id, p.hash, epoch, p.error, p.issue, full].join("/");
  useEffect(() => {
    const hit = recent.get(key);
    if (hit) {
      recent.delete(key);
      recent.set(key, hit);
      set({ key, src: hit.url });
      return;
    }
    let active = true;
    const t = setTimeout(
      () => {
        api<string>("image", p.id, full).then((src) => {
          if (active)
            set({
              key,
              src: full && src.startsWith("data:") ? remember(key, src) : src,
            });
        });
      },
      full ? 25 : 40,
    );
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [p.id, key, full]);
  return result.key === key ? result.src : recent.get(key)?.url || "";
}
function Placeholder({ value }: { value: string }) {
  return (
    <div className="placeholder">
      {value ? (
        <>
          <ImageOff size={20} />
          {value}
        </>
      ) : (
        <LoaderCircle className="loader" size={18} />
      )}
    </div>
  );
}
function Thumb({ p, epoch }: { p: Photo; epoch: number }) {
  const src = useImage(p, false, epoch);
  return src.startsWith("data:") ? (
    <img alt={p.name} src={src} draggable={false} />
  ) : (
    <Placeholder value={src} />
  );
}
export function Gallery({
  items,
  current,
  select,
  open,
  selection,
  toggle,
  strip = false,
  epoch,
  counts,
}: {
  items: Photo[];
  current?: Photo;
  select: (id: string) => void;
  open: () => void;
  selection: Set<string>;
  toggle: (id: string) => void;
  strip?: boolean;
  epoch: number;
  counts: Map<string, number>;
}) {
  const ref = useRef<HTMLDivElement>(null),
    { w, h } = useSize(ref);
  const [scroll, set] = useState(0);
  const cols = strip ? 1 : Math.max(1, Math.floor(w / 195)),
    width = strip ? 112 : w / cols,
    height = strip ? 95 : Math.round(width * 0.68) + 38;
  const step = strip ? width : height,
    view = strip ? w : h;
  const first = Math.max(0, Math.floor(scroll / step) - 1) * cols;
  const idx = items.findIndex((p) => p.id === current?.id);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || idx < 0) return;
    const prop = strip ? "scrollLeft" : "scrollTop",
      start = Math.floor(idx / cols) * step;
    if (start < el[prop] || start + step > el[prop] + view)
      el[prop] = Math.max(0, start - (view - step) / 2);
  }, [idx, cols, step, view, strip]);
  return (
    <div
      ref={ref}
      className={strip ? "strip" : "grid"}
      onScroll={(e) =>
        set(strip ? e.currentTarget.scrollLeft : e.currentTarget.scrollTop)
      }
      onWheel={(e) => {
        if (strip) e.currentTarget.scrollLeft += e.deltaY;
      }}
    >
      <div
        style={{
          position: "relative",
          width: strip ? items.length * width : "100%",
          height: strip ? height : Math.ceil(items.length / cols) * height,
        }}
      >
        {items
          .slice(first, first + (Math.ceil(view / step) + 3) * cols)
          .map((p, i) => {
            const n = first + i;
            return (
              <div
                role="option"
                aria-selected={current?.id === p.id}
                tabIndex={current?.id === p.id ? 0 : -1}
                onKeyDown={(e) => {
                  if (e.key === "Enter") open();
                }}
                className={
                  "tile s" + p.status + (current?.id === p.id ? " active" : "")
                }
                key={p.id}
                style={{
                  top: strip ? 0 : Math.floor(n / cols) * height,
                  left: (strip ? n : n % cols) * width,
                  width,
                  height,
                }}
                onClick={(e) => {
                  select(p.id);
                  if (e.ctrlKey || e.shiftKey) toggle(p.id);
                }}
                onDoubleClick={open}
              >
                <section>
                  <Thumb p={p} epoch={epoch} />
                  <button
                    type="button"
                    aria-label={"選択 " + p.name}
                    aria-pressed={selection.has(p.id)}
                    className={"pick " + (selection.has(p.id) ? "chosen" : "")}
                    onClick={(e) => {
                      e.stopPropagation();
                      select(p.id);
                      toggle(p.id);
                    }}
                  >
                    {selection.has(p.id) && <Check size={14} />}
                  </button>
                  {!strip && (
                    <small>
                      {p.ext}
                      {p.group ? "　連写 " + (counts.get(p.group) || "") : ""}
                      {p.rep ? " ◆" : ""}
                    </small>
                  )}
                  <footer>
                    <i />
                    <span>{p.name}</span>
                    {!!p.stars && <b>★{p.stars}</b>}
                  </footer>
                </section>
              </div>
            );
          })}
      </div>
    </div>
  );
}
export type Zoom = { x: number; y: number; k: number };
export const fit = { x: 0.5, y: 0.5, k: 0 };
const bound = (v: number) => Math.min(1, Math.max(0, v));
export function Frame({
  p,
  active,
  select,
  z,
  zoom,
  epoch,
  compare,
}: {
  p: Photo;
  active: boolean;
  select: () => void;
  z: Zoom;
  zoom: (v: Zoom) => void;
  epoch: number;
  compare: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null),
    { w, h } = useSize(ref),
    src = useImage(p, true, epoch);
  const drag = useRef<{ x: number; y: number; z: Zoom } | null>(null);
  const pw = p.width || 1,
    ph = p.height || 1,
    scale = z.k || Math.min(w / pw, h / ph),
    width = scale * pw,
    height = scale * ph;
  const centered = (total: number, len: number, c: number) =>
    len <= total
      ? (total - len) / 2
      : Math.min(0, Math.max(total - len, total / 2 - len * c));
  const left = centered(w, width, z.x),
    top = centered(h, height, z.y);
  return (
    <section
      className={"frame s" + p.status + (active && compare ? " active" : "")}
      onPointerDown={select}
    >
      <div
        role="application"
        aria-label="ズームとパン"
        ref={ref}
        className="viewport"
        onWheel={(e) => {
          const box = e.currentTarget.getBoundingClientRect(),
            x = e.clientX - box.left,
            y = e.clientY - box.top;
          const k = Math.max(
            0.01,
            Math.min(12, scale * (e.deltaY > 0 ? 0.8 : 1.25)),
          );
          zoom({
            x: bound((x - left) / width + (0.5 * w - x) / (pw * k)),
            y: bound((y - top) / height + (0.5 * h - y) / (ph * k)),
            k,
          });
        }}
        onDoubleClick={() =>
          zoom(z.k ? fit : { ...fit, k: 1 / window.devicePixelRatio })
        }
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, z };
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d && d.z.k)
            zoom({
              ...d.z,
              x: bound(d.z.x + (d.x - e.clientX) / width),
              y: bound(d.z.y + (d.y - e.clientY) / height),
            });
        }}
      >
        {src.startsWith("data:") || src.startsWith("blob:") ? (
          <img
            alt={p.name}
            draggable={false}
            style={{ width, height, left, top }}
            src={src}
          />
        ) : (
          <Placeholder value={src} />
        )}
      </div>
      <footer>
        <div className="frame-caption">
          <span>
            <i />
            <strong>{p.name}</strong>
          </span>
          <span>
            {states[p.status]} · ★{p.stars}
          </span>
          <span>
            {p.kind || "不明"} {p.width} × {p.height}
          </span>
          <span>
            {z.k
              ? Math.round(z.k * 100 * window.devicePixelRatio) + "%"
              : "フィット"}
          </span>
        </div>
        {compare && (
          <div className="frame-caption">
            <span>{p.camera || "カメラ不明"}</span>
            <span>{p.mm || "不明"} mm</span>
            <span>{ss(p.sec)}</span>
            <span>F {p.f || "不明"}</span>
            <span>ISO {p.iso || "不明"}</span>
          </div>
        )}
      </footer>
    </section>
  );
}
