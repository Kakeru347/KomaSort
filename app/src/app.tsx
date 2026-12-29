import { Guide } from "./guide";
import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useLayoutEffect,
} from "react";
import { createRoot } from "react-dom/client";
import { FolderOpen, Settings2, LayoutGrid, Image as Single, Columns2, ChartNoAxesColumn, Upload, Undo2, RefreshCw, PanelLeft, PanelRight, Search, Scan, ChevronLeft, ChevronRight, Focus, Link2, Star, X, Check, Clock, Minus, Circle, ZoomIn, ZoomOut } from "./icons";
import {
  defaults,
  states,
  ss,
  type Session,
  type Photo,
  type Settings,
  type Rating,
  type Task,
} from "./model";
import { matches } from "./stats";
import { Gallery, Frame, fit, forgetFrames, type Zoom } from "./view";
import {
  Library,
  Modal,
  Output,
  Preferences,
  Editor,
  Analysis,
  combo,
} from "./dialogs";
import { api, notify, mb, folder } from "./api";
import "./style.css";
const sorts = ["撮影日時", "ファイル名", "評価順"];
const blank = {
  q: "",
  status: -1,
  stars: -1,
  ext: "",
  from: "",
  to: "",
  color: "",
  folder: "",
  burst: false,
  errors: false,
};
const icons = [Circle, Check, Clock, Minus];
const tally = (a: Photo[]) =>
  states.map((_, i) => a.filter((p) => p.status === i).length);
function App() {
  const scanToken = useRef("");
  const [scanning, setScanning] = useState(false);
  const [direction, setDirection] = useState(1);
  const panelFocus = useRef<string | null>(null);
  const [s, session] = useState<Session>(),
    [sessions, setSessions] = useState<Session[]>([]),
    [cfg, config] = useState(defaults),
    [bytes, disk] = useState(0);
  const [all, photos] = useState<Photo[]>([]),
    [current, choose] = useState(""),
    [selection, select] = useState(new Set<string>()),
    [mode, view] = useState(0),
    [comp, compare] = useState<string[]>([]);
  const [filters, filter] = useState(blank),
    [sort, order] = useState(0),
    [left, l] = useState(window.innerWidth > 1000),
    [right, r] = useState(window.innerWidth > 1000),
    [fold, collapse] = useState(false);
  const [sync, link] = useState(true),
    [positions, pos] = useState<Record<string, Zoom>>({}),
    [epoch, bump] = useState(0);
  const [modal, show] = useState(""),
    [task, progress] = useState<Task | null>(null),
    [toast, message] = useState(""),
    [anchor, base] = useState("");
  const [manageId, manage] = useState("");
  const [cleaning, setCleaning] = useState(false);
  const refresh = useCallback(async () => {
    const v = await api<{
      sessions: Session[];
      settings: Settings;
      bytes: number;
    }>("list");
    setSessions(v.sessions);
    config(v.settings);
    disk(v.bytes);
  }, []);
  useEffect(() => {
    refresh();
    window.komasort.onTask((t) => {
      if (t?.scan) {
        if (t.scan.token !== scanToken.current) return;
        const batch = t.scan.added;
        if (batch.length) photos((prev) => prev.concat(batch));
      }
      progress(t);
    });
    let timer: number;
    const toast = (e: Event) => {
      message((e as CustomEvent).detail);
      clearTimeout(timer);
      timer = window.setTimeout(() => message(""), 5500);
    };
    window.addEventListener("toast", toast);
    return () => window.removeEventListener("toast", toast);
  }, [refresh]);
  useEffect(() => {
    document.documentElement.dataset.theme = cfg.theme;
  }, [cfg.theme]);
  useEffect(() => {
    document.documentElement.dataset.layout = "astryx";
  }, []);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 1000px)");
    const adapt = () => {
      if (query.matches) {
        const panel = document.activeElement?.closest(".workspace aside");
        if (panel?.id)
          document
            .querySelector<HTMLButtonElement>(`[aria-controls="${panel.id}"]`)
            ?.focus();
        l(false);
        r(false);
      }
    };
    adapt();
    query.addEventListener("change", adapt);
    return () => query.removeEventListener("change", adapt);
  }, []);
  function leavePanel(
    event: React.FocusEvent<HTMLElement>,
    side: "left" | "right",
  ) {
    if (window.innerWidth > 1000) return;
    if (
      event.relatedTarget &&
      event.currentTarget.contains(event.relatedTarget as Node)
    )
      return;
    // Closing before the next paint exposes the destination reached by Tab or
    // Shift+Tab, including controls underneath the temporary panel.
    if (side === "left") l(false);
    else r(false);
  }
  useLayoutEffect(() => {
    const id = panelFocus.current;
    if (!id) return;
    if (!(id === "filters" ? left : right)) return;
    panelFocus.current = null;
    const controls = document.querySelectorAll<HTMLElement>(
      `#${id} button, #${id} input, #${id} select`,
    );
    Array.from(controls)
      .find((el) => el.getClientRects().length && !el.hasAttribute("disabled"))
      ?.focus();
  }, [left, right]);
  function togglePanel(side: "left" | "right") {
    const opened = side === "left" ? left : right;
    const id = side === "left" ? "filters" : "photo-info";
    if (opened)
      document
        .querySelector<HTMLButtonElement>(`[aria-controls="${id}"]`)
        ?.focus();
    else if (window.innerWidth <= 1000)
      panelFocus.current = id;
    if (side === "left") l(!left);
    else r(!right);
    if (window.innerWidth <= 1000) {
      if (side === "left") r(false);
      else l(false);
    }
  }
  const byId = useMemo(() => new Map(all.map((p) => [p.id, p])), [all]);
  const selected = Array.from(selection)
    .map((id) => byId.get(id)!)
    .filter(Boolean);
  const ref = byId.get(anchor);
  const filtered = useMemo(() => {
    const { q, status, stars, ext, from, to, color, folder, burst, errors } =
      filters;
    const a = all.filter(
      (p) =>
        matches(p, q, status, stars, ext, from, to, color, folder) &&
        (!burst || p.group) &&
        (!errors || p.issue || p.error),
    );
    const collator = new Intl.Collator("ja", { numeric: true });
    return a.sort(
      (x, y) =>
        (sort === 0
          ? (x.time || "z").localeCompare(y.time || "z")
          : sort === 2
            ? y.stars - x.stars || x.status - y.status
            : 0) ||
        collator.compare(x.name, y.name) ||
        x.rel.localeCompare(y.rel),
    );
  }, [all, filters, sort]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of filtered)
      if (p.group) m.set(p.group, (m.get(p.group) || 0) + 1);
    return m;
  }, [filtered]);
  const items = useMemo(() => {
    if (!fold) return filtered;
    const reps = new Map<string, string>();
    for (const p of filtered)
      if (p.group && (!reps.has(p.group) || p.rep)) reps.set(p.group, p.id);
    return filtered.filter((p) => !p.group || reps.get(p.group) === p.id);
  }, [fold, filtered]);
  const comparison = comp.map((id) => byId.get(id)!).filter(Boolean);
  const visible = mode === 2 ? comparison : items;
  const p = visible.find((v) => v.id === current) || visible[0];
  const idx = visible.indexOf(p);
  const targets = mode !== 2 && selected.length ? selected : p ? [p] : [];
  const totals = useMemo(() => tally(all), [all]),
    part = useMemo(() => tally(filtered), [filtered]);
  const folders = useMemo(
    () =>
      Array.from(
        new Set(all.map((x) => x.rel.slice(0, x.rel.lastIndexOf("/") + 1))),
      ).filter(Boolean),
    [all],
  );
  const types = useMemo(
    () => Array.from(new Set(all.map((x) => x.ext))),
    [all],
  );
  const update = (props: Partial<typeof blank>) =>
    filter((v) => ({ ...v, ...props }));
  const toggle = (id: string) =>
    select((prev) => {
      const x = new Set(prev);
      if (x.has(id)) x.delete(id);
      else x.add(id);
      return x;
    });
  // Keep the same photo active if a later batch sorts before it.
  useLayoutEffect(() => {
    if (scanning && p && p.id !== current) choose(p.id);
  }, [scanning, p, current]);
  const nextId = items[idx + direction]?.id;
  useEffect(() => {
    if (mode !== 1 || !nextId) return;
    // Dispatch after the current image's request, before the next key press.
    const timer = setTimeout(() => api("prefetch", nextId), 45);
    return () => {
      clearTimeout(timer);
      void api("prefetch", null);
    };
  }, [mode, nextId]);
  const move = (delta: number) => {
    const next = visible[idx + delta];
    if (next) {
      setDirection(Math.sign(delta));
      if (mode !== 2 && selection.size === 1) select(new Set());
      choose(next.id);
    }
  };
  const setMode = (v: number) => {
    if (v === 2) {
      if (selected.length < 2 || selected.length > 4) {
        notify("比較する写真を2〜4枚チェックしてください");
        return;
      }
      compare(selected.map((x) => x.id));
      choose(selected[0].id);
    } else if (p) choose(p.id);
    pos({});
    view(v);
  };
  const apply = (changes: Photo[]) => {
    const m = new Map(changes.map((x) => [x.id, x]));
    photos((prev) => prev.map((x) => m.get(x.id) || x));
  };
  async function rate(value: Partial<Rating>, single = false) {
    if (!p || !s) return;
    const list = single || targets.length === 1 ? [p] : targets;
    if (
      list.length > 1 &&
      !window.confirm(
        list.length +
          " 枚を「" +
          (value.status !== undefined
            ? states[value.status]
            : "★" + value.stars) +
          "」に変更しますか？",
      )
    )
      return;
    const result = await api<Photo[]>(
      "change",
      s.id,
      list.map((x) => ({ id: x.id, value })),
    );
    apply(result);
    if (cfg.auto && list.length === 1 && mode !== 2 && !single) move(1);
    else if (
      mode !== 2 &&
      list.length === 1 &&
      filters.status >= 0 &&
      value.status !== undefined &&
      value.status !== filters.status
    )
      choose((items[idx + 1] || items[idx - 1])?.id || "");
  }
  const undo = async () => {
    if (!s) return;
    const v = await api<Photo[]>("undo", s.id);
    apply(v);
    if (v.length) choose(v[0].id);
    notify(
      v.length
        ? v.length + " 枚の変更を取り消しました"
        : "取り消す操作がありません",
    );
  };
  const zoom = (id: string, z: Zoom) =>
    pos((v) => ({ ...v, [sync ? "all" : id]: z }));
  const zFor = (id: string) => positions[sync ? "all" : id] || fit;
  const actual = () => {
    if (p) {
      if (!mode) view(1);
      zoom(
        p.id,
        zFor(p.id).k ? fit : { ...fit, k: 1 / window.devicePixelRatio },
      );
    }
  };
  const close = () => {
    if (cleaning) return;
    if (modal === "出力" && s) api<Photo[]>("photos", s.id).then(photos);
    show("");
  };
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape" && modal) {
        close();
        return;
      }
      if (
        modal ||
        !s ||
        /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)
      )
        return;
      const i = cfg.keys.indexOf(combo(e));
      if (i < 0) return;
      e.preventDefault();
      if (i < 2) move(i ? 1 : -1);
      else if (i === 2) setMode(mode === 0 ? 1 : 0);
      else if (i === 3) setMode(2);
      else if (i <= 7) rate({ status: [1, 2, 3, 0][i - 4] });
      else if (i <= 13) rate({ stars: i - 8 });
      else if (i === 14) undo();
      else if (i === 15) actual();
      else if (mode === 2) setMode(1);
      else if (p && zFor(p.id).k) pos({});
      else if (selection.size) select(new Set());
      else setMode(0);
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  const warm = async (id: string) => {
    await api("warm", id);
    await refresh();
  };
  const scan = async (id: string, root?: string) => {
    if (scanToken.current) return;
    const token = crypto.randomUUID();
    scanToken.current = token;
    setScanning(true);
    try {
      const { items, problems } = await api<{
        items: Photo[];
        problems: string[];
      }>("scan", id, root, token);
      if (scanToken.current !== token) return;
      photos(items);
      // A transient read failure is local to the viewer, not the photo row.
      bump((n) => n + 1);
      session((x) =>
        x?.id === id
          ? { ...x, root: root || x.root, partial: false, count: items.length }
          : x,
      );
      notify(
        items.length + " 件を確認・リンク等の対象外 " + problems.length + " 件",
      );
    } catch (error) {
      const rows = await api<Photo[]>("photos", id);
      const { sessions } = await api<{ sessions: Session[] }>("list");
      if (scanToken.current !== token) return;
      const saved = sessions.find((v) => v.id === id);
      photos(rows);
      session(saved);
      notify(
        (error instanceof Error ? error.message : "読込失敗") +
          (saved?.partial ? "・登録済み " + rows.length + " 枚を保存" : ""),
      );
    } finally {
      if (scanToken.current === token) {
        scanToken.current = "";
        setScanning(false);
        await refresh();
      }
    }
  };
  const open = async (v: Session, rescan = false) => {
    session(v);
    setDirection(1);
    view(0);
    filter(blank);
    select(new Set());
    choose("");
    compare([]);
    pos({});
    order(0);
    collapse(false);
    base("");
    photos(await api<Photo[]>("photos", v.id));
    if (rescan) await scan(v.id);
  };
  const group = async (action: string) => {
    photos(
      await api<Photo[]>(
        "group",
        s!.id,
        action === "rep" ? [p.id] : targets.map((v) => v.id),
        action,
      ),
    );
    select(new Set());
    notify("グループを更新しました");
  };
  const key = (i: number) => cfg.keys[i].toUpperCase();
  const busy = scanning || (!!task && !task.message.startsWith("サムネイル"));
  const incomplete = !!s?.partial || scanning;
  const gallery = {
    items,
    current: p,
    select: choose,
    open: () => setMode(1),
    selection,
    toggle,
    epoch,
    counts,
  };
  const condition = [
    "検索 " + (filters.q || "すべて"),
    states[filters.status],
    filters.stars >= 0 ? "★" + filters.stars : "",
    filters.ext,
    filters.from,
    filters.to,
    filters.folder,
    filters.color,
    filters.burst ? "連写" : "",
    filters.errors ? "要確認" : "",
  ]
    .filter(Boolean)
    .join(" / ");
  return (
    <div className="app">
      <header className="top">
        <strong className="brand">
          <img src="icon.png" alt="" className="product-logo" />
          KomaSort
        </strong>
        <button
          type="button"
          title={s ? "撮影セッションへ戻る: " + s.name : "撮影セッション"}
          className="session-back"
          disabled={!s || busy}
          onClick={async () => {
            if (task) await api("stop");
            forgetFrames();
            session(undefined);
            photos([]);
            refresh();
          }}
        >
          <FolderOpen />
          <span className="session-label">{s?.name || "セッション"}</span>
        </button>
        {s && (
          <>
            <nav aria-label="写真の表示方法">
              {[LayoutGrid, Single, Columns2].map((Icon, i) => (
                <button
                  type="button"
                  key={sorts[i]}
                  disabled={
                    i === 2 && (selected.length < 2 || selected.length > 4)
                  }
                  className={mode === i ? "on" : ""}
                  aria-pressed={mode === i}
                  onClick={() => setMode(i)}
                >
                  <Icon />
                  {["一覧", "単体", "比較"][i]}
                </button>
              ))}
            </nav>
            <button
              type="button"
              title="分析"
              disabled={incomplete}
              onClick={() => show("撮影分析")}
            >
              <ChartNoAxesColumn />
              <span>分析</span>
            </button>

            <button
              type="button"
              className="primary"
              disabled={incomplete}
              onClick={() => show("出力")}
            >
              <Upload />
              出力
            </button>
          </>
        )}
        <button type="button" title="使い方" onClick={() => show("使い方")}>使い方</button>
        <button
          type="button"
          className="settings"
          title="設定"
          onClick={() => {
            manage("");
            refresh();
            show("設定");
          }}
        >
          <Settings2 />
        </button>
      </header>
      {!s ? (
        <Library
          sessions={sessions}
          open={open}
          manage={(id) => {
            manage(id);
            refresh();
            show("設定");
          }}
          ingest={() => show("取り込み")}
        />
      ) : (
        <>
          <div className="tools">
            <button
              type="button"
              title="フィルター"
              aria-expanded={left}
              aria-controls="filters"
              onPointerDown={(e) => {
                if (e.button === 0) e.preventDefault();
              }}
              className={left ? "on" : ""}
              onClick={() => togglePanel("left")}
            >
              <PanelLeft />
              <span>絞り込み</span>
            </button>
            <div className="search">
              <Search />
              <input
                aria-label="写真を検索"
                placeholder="ファイル名・タグ・メモ"
                value={filters.q}
                onChange={(e) => update({ q: e.target.value })}
              />
            </div>
            <select
              aria-label="並び順"
              value={sort}
              onChange={(e) => {
                if (+e.target.value === 4) base(p?.id);
                order(+e.target.value);
              }}
            >
              {sorts.map((v, i) => (
                <option key={v} value={i}>
                  {v}
                </option>
              ))}
            </select>
            <button
              type="button"
              title={s.partial ? "未登録の写真から再開" : "再スキャン"}
              disabled={!!task || scanning}
              onClick={() => scan(s.id)}
            >
              <RefreshCw />
            </button>
            <button type="button" title="元に戻す" onClick={undo}>
              <Undo2 />
            </button>
            <div className="spacer" />
            {!!selection.size && (
              <button type="button" onClick={() => select(new Set())}>
                {selection.size} 枚選択 <X />
              </button>
            )}
            {!!mode && p && (
              <>
                {mode === 2 && (
                  <button
                    type="button"
                    className={sync ? "on" : ""}
                    onClick={() => {
                      const z = zFor(p.id);
                      pos(
                        sync
                          ? Object.fromEntries(comp.map((id) => [id, z]))
                          : { all: z },
                      );
                      link(!sync);
                    }}
                  >
                    <Link2 />
                    同期
                  </button>
                )}
                <button
                  type="button"
                  title="フィット"
                  onClick={() => zoom(p.id, fit)}
                >
                  <Scan />
                </button>
                <button
                  type="button"
                  title="表示元の等倍"
                  onClick={() =>
                    zoom(p.id, { ...fit, k: 1 / window.devicePixelRatio })
                  }
                >
                  1:1
                </button>
                {[ZoomOut, ZoomIn].map((Icon, i) => (
                  <button
                    type="button"
                    key={i ? "plus" : "minus"}
                    aria-label={i ? "拡大" : "縮小"}
                    onClick={() =>
                      zoom(p.id, {
                        ...zFor(p.id),
                        k: Math.min(
                          10,
                          Math.max(
                            0.01,
                            (zFor(p.id).k || 0.5) * (i ? 1.25 : 0.8),
                          ),
                        ),
                      })
                    }
                  >
                    <Icon />
                  </button>
                ))}
              </>
            )}
            <button
              type="button"
              title="写真情報"
              aria-expanded={right}
              aria-controls="photo-info"
              onPointerDown={(e) => {
                if (e.button === 0) e.preventDefault();
              }}
              className={right ? "on" : ""}
              onClick={() => togglePanel("right")}
            >
              <PanelRight />
              <span>評価・情報</span>
            </button>
          </div>
          {s.partial && !scanning && (
            <div className="resume">
              <span>読み込み未完了 · {all.length} 枚を保存済み</span>
              <button
                type="button"
                className="primary"
                disabled={!!task}
                onClick={() => scan(s.id)}
              >
                読み込みを再開
              </button>
            </div>
          )}
          <div className="workspace">
            {left && (
              <aside
                id="filters"
                aria-label="写真の絞り込み"
                onBlur={(e) => leavePanel(e, "left")}
              >
                <button
                  type="button"
                  className="panel-close"
                  onClick={() => {
                    l(false);
                    document
                      .querySelector<HTMLButtonElement>(
                        '[aria-controls="filters"]',
                      )
                      ?.focus();
                  }}
                >
                  <X />
                  絞り込みを閉じる
                </button>
                <div className="row">
                  <h4>フィルター</h4>
                  <button type="button" onClick={() => filter(blank)}>
                    リセット
                  </button>
                </div>
                {["すべて", ...states].map((v, i) => (
                  <button
                    type="button"
                    key={v}
                    aria-pressed={filters.status === i - 1}
                    className={
                      "filter s" +
                      (i - 1) +
                      (filters.status === i - 1 ? " on" : "")
                    }
                    onClick={() => update({ status: i - 1 })}
                  >
                    <i />
                    {v}
                    <span>{i ? totals[i - 1] : all.length}</span>
                  </button>
                ))}
                <hr />
                <select
                  value={filters.folder}
                  onChange={(e) => update({ folder: e.target.value })}
                >
                  <option value="">全フォルダー</option>
                  {folders.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
                <select
                  value={filters.stars}
                  onChange={(e) => update({ stars: +e.target.value })}
                >
                  <option value="-1">すべての星</option>
                  {[0, 1, 2, 3, 4, 5].map((v) => (
                    <option key={v} value={v}>
                      {v ? "★".repeat(v) : "星なし"}
                    </option>
                  ))}
                </select>
                <select
                  value={filters.ext}
                  onChange={(e) => update({ ext: e.target.value })}
                >
                  <option value="">全形式</option>
                  {types.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <select
                  value={filters.color}
                  onChange={(e) => update({ color: e.target.value })}
                >
                  <option value="">全ラベル</option>
                  {["赤", "黄", "緑", "青", "紫"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <h4>撮影日時</h4>
                {(["from", "to"] as const).map((k) => (
                  <input
                    key={k}
                    aria-label={k}
                    type="datetime-local"
                    value={filters[k]}
                    onChange={(e) => update({ [k]: e.target.value })}
                  />
                ))}
                <label>
                  <input
                    type="checkbox"
                    checked={filters.errors}
                    onChange={(e) => update({ errors: e.target.checked })}
                  />
                  要確認のみ
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={filters.burst}
                    onChange={(e) => update({ burst: e.target.checked })}
                  />
                  連写のみ
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={fold}
                    onChange={(e) => collapse(e.target.checked)}
                  />
                  連写をまとめる
                </label>
                <button
                  type="button"
                  disabled={incomplete}
                  onClick={() => select(new Set(filtered.map((x) => x.id)))}
                >
                  条件内を全選択
                </button>
                <hr />
                <details>
                  <summary>カタログ操作</summary>
                  <button
                    type="button"
                    disabled={!!task || incomplete}
                    onClick={() => warm(s.id)}
                  >
                    生成を再開
                  </button>
                  <button
                    type="button"
                    disabled={!!task || incomplete}
                    onClick={async () => {
                      await api("regenerate", s.id);
                      forgetFrames();
                      bump((n) => n + 1);
                      await refresh();
                    }}
                  >
                    キャッシュ再生成
                  </button>
                  <button
                    type="button"
                    disabled={!!task || incomplete}
                    onClick={async () => {
                      const dir = await folder();
                      if (
                        dir &&
                        window.confirm(
                          dir +
                            " の写真を照合し、全写真が一致した場合に再リンクしますか？ 対象外拡張子の通常ファイルは照合対象に含めません。",
                        )
                      )
                        scan(s.id, dir);
                    }}
                  >
                    移動先に再リンク
                  </button>
                </details>
              </aside>
            )}
            <main className="center">
              {!p ? (
                <div className="empty">
                  <Focus size={42} />
                  <h3>
                    {task
                      ? "読み込み中…"
                      : all.length
                        ? "条件に一致する写真がありません"
                        : "写真がありません"}
                  </h3>
                  <button
                    type="button"
                    disabled={!!task || scanning}
                    onClick={() => (all.length ? filter(blank) : scan(s.id))}
                  >
                    {all.length ? "条件を解除" : "再スキャン"}
                  </button>
                </div>
              ) : !mode ? (
                <Gallery {...gallery} />
              ) : (
                <div
                  className={"frames count" + (mode === 2 ? visible.length : 1)}
                >
                  {(mode === 2 ? comparison : [p]).map((x) => (
                    <Frame
                      key={x.id}
                      p={x}
                      active={p === x}
                      select={() => choose(x.id)}
                      z={zFor(x.id)}
                      zoom={(v) => zoom(x.id, v)}
                      epoch={epoch}
                      compare={mode === 2}
                    />
                  ))}
                </div>
              )}
            </main>
            {right && (
              <aside
                onBlur={(e) => leavePanel(e, "right")}
                className="info"
                id="photo-info"
                aria-label="評価と写真情報"
              >
                <div className="panel-heading">
                  <h4>評価・写真情報</h4>
                  <button
                    type="button"
                    title="写真情報を閉じる"
                    onClick={() => {
                      r(false);
                      document
                        .querySelector<HTMLButtonElement>(
                          '[aria-controls="photo-info"]',
                        )
                        ?.focus();
                    }}
                  >
                    <X />
                  </button>
                </div>
                {p && (
                  <>
                    <h3 title={p.rel}>{p.name}</h3>
                    <small className="photo-summary">
                      <span>{p.kind || p.ext}</span>
                      <span>
                        {p.width || "—"} × {p.height || "—"}
                      </span>
                      <span>{mb(p.size)}</span>
                    </small>
                    {(p.issue || p.error) && (
                      <p className="warn">
                        {p.issue || p.error}
                        <button
                          type="button"
                          disabled={!!task}
                          onClick={() => scan(s.id)}
                        >
                          再読込
                        </button>
                      </p>
                    )}
                    <h4>
                      {targets.length > 1
                        ? targets.length + " 枚を一括評価"
                        : "評価"}
                    </h4>
                    <div className="ratings">
                      {states.map((v, i) => {
                        const Icon = icons[i];
                        return (
                          <button
                            type="button"
                            key={v}
                            aria-pressed={p.status === i}
                            className={
                              "s" + i + (p.status === i ? " marked" : "")
                            }
                            onClick={() => rate({ status: i })}
                          >
                            <Icon />
                            {v}
                            <kbd>{key([7, 4, 5, 6][i])}</kbd>
                          </button>
                        );
                      })}
                    </div>
                    <div className="stars">
                      {[1, 2, 3, 4, 5].map((v) => (
                        <button
                          type="button"
                          key={v}
                          title={"星" + v}
                          onClick={() => rate({ stars: v })}
                        >
                          <Star fill={p.stars >= v ? "currentColor" : "none"} />
                        </button>
                      ))}
                      <button
                        type="button"
                        title="星なし"
                        onClick={() => rate({ stars: 0 })}
                      >
                        <X />
                      </button>
                    </div>
                    <hr />
                    <h4>撮影情報</h4>
                    <dl>
                      {Object.entries({
                        撮影日時: p.time?.replace("T", " "),
                        時差: p.zone,
                        カメラ: p.camera,
                        レンズ: p.lens,
                        焦点距離: p.mm && p.mm + " mm",
                        絞り: p.f && "F" + p.f,
                        露光: ss(p.sec),
                        ISO: p.iso,
                      }).map(([k, v]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd>{v ?? "不明"}</dd>
                        </div>
                      ))}
                    </dl>

                    <button type="button" onClick={() => show("ラベルとメモ")}>
                      {p.color || "ラベル"}・{p.tags || "タグ"}・メモ
                    </button>
                    <p>{p.note}</p>
                    <hr />
                    <h4>グループ</h4>
                    {p.group && (
                      <button
                        type="button"
                        onClick={() =>
                          select(
                            new Set(
                              all
                                .filter((x) => x.group === p.group)
                                .map((x) => x.id),
                            ),
                          )
                        }
                      >
                        連写を選択
                      </button>
                    )}
                    {(p.pair || p.link) && (
                      <button
                        type="button"
                        onClick={() =>
                          select(
                            new Set(
                              all
                                .filter((x) =>
                                  p.link
                                    ? p.link === x.link
                                    : p.pair === x.pair,
                                )
                                .map((x) => x.id),
                            ),
                          )
                        }
                      >
                        {p.link ? "関連" : "ペア候補"}を選択
                      </button>
                    )}
                    <details>
                      <summary>手動で調整</summary>
                      {Object.entries({
                        group: "選択を新しい組へ",
                        merge: "組を結合",
                        split: "組から分離",
                        rep: "現在の写真を代表に",
                        link: "関連付け",
                        unlink: "関連解除",
                        reset: "連写を再計算",
                      }).map(([k, v]) => (
                        <button
                          type="button"
                          key={k}
                          disabled={
                            busy ||
                            incomplete ||
                            (["group", "merge", "link"].includes(k) &&
                              targets.length < 2) ||
                            (k === "rep" && !p.group)
                          }
                          onClick={() => group(k)}
                        >
                          {v}
                        </button>
                      ))}
                    </details>
                  </>
                )}
              </aside>
            )}
          </div>
          <div className="film">
            <button
              type="button"
              aria-label="前の写真"
              onClick={() => move(-1)}
              disabled={idx <= 0}
            >
              <ChevronLeft />
            </button>
            <Gallery {...gallery} strip />
            <button
              type="button"
              aria-label="次の写真"
              onClick={() => move(1)}
              disabled={idx >= visible.length - 1}
            >
              <ChevronRight />
            </button>
          </div>
          <footer className="bottom">
            <b>
              {idx + 1} / {visible.length}
            </b>
            <span>
              全体 {all.length - totals[0]} / {all.length} 評価済
            </span>
            <span>条件内 {filtered.length} 枚</span>
            {states.map((v, i) => (
              <span key={v} className={"s" + i}>
                <i />
                {v} {part[i]}
              </span>
            ))}
            <span className="spacer" />
            <small>自動保存</small>
          </footer>
        </>
      )}
      {modal && (
        <Modal title={modal} close={close} locked={cleaning}>
          {modal === "使い方" && <Guide />}
          {modal === "設定" && (
            <Preferences
              settings={cfg}
              bytes={bytes}
              sessions={sessions}
              manageId={manageId}
              activeId={s?.id}
              busy={scanning || !!task}
              cleaning={cleaning}
              setCleaning={setCleaning}
              cleaned={async (id) => {
                if (id && id === s?.id) {
                  // Unmount the viewer so it cannot immediately repopulate the cache.
                  forgetFrames();
                  session(undefined);
                  photos([]);
                  select(new Set());
                  compare([]);
                  choose("");
                  view(0);
                }
                await refresh();
              }}
              apply={async (v) => {
                await api("settings", v);
                config(v);
                close();
              }}
            />
          )}
          {["取り込み", "出力"].includes(modal) && (
            <Output
              ingest={!s}
              s={s}
              all={all}
              filtered={filtered}
              chosen={selected}
            />
          )}
          {modal === "撮影分析" && s && (
            <Analysis
              items={filtered}
              sessions={sessions}
              s={s}
              condition={condition}
            />
          )}
          {modal === "ラベルとメモ" && p && (
            <Editor
              p={p}
              save={(v) => {
                rate(v, true);
                close();
              }}
            />
          )}
        </Modal>
      )}
      {task && (
        <div className={scanning ? "task scan-task" : "task"} role="status">
          <span>
            {task.message} {task.done} / {task.total || "…"}
          </span>
          {task.scan && task.done < task.total && (
            <span>
              {task.scan.perMinute && task.scan.seconds !== undefined
                ? `${task.scan.perMinute} 枚/分 · 残り約${
                    task.scan.seconds >= 60
                      ? Math.ceil(task.scan.seconds / 60) + "分"
                      : Math.max(1, task.scan.seconds) + "秒"
                  }`
                : "残り時間を計算中…"}
            </span>
          )}
          <progress max={task.total || 1} value={task.done} />
          <button type="button" onClick={() => api("stop")}>
            中断
          </button>
        </div>
      )}
      {toast && (
        <button type="button" className="toast" onClick={() => message("")}>
          {toast}
        </button>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
