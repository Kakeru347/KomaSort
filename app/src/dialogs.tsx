import { useState, useEffect, useRef, useId, type ReactNode } from "react";
import { FolderOpen, X, Plus, HardDrive, Pencil, ChevronRight, FolderInput, Images } from "./icons";
import { api, folder, mb, notify } from "./api";
import { StorageHint, PreferencesPages, type PageProps } from "./settings";
import {
  keys,
  labels,
  states,
  raw,
  type Session,
  type Photo,
  type Plan,
  type Settings,
  type Rating,
} from "./model";
import { metrics, stats } from "./stats";
export function Modal({
  title,
  close,
  locked,
  children,
}: {
  title: string;
  close: () => void;
  locked?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const heading = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const panel = ref.current;
    if (!panel) return;
    const focusable = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]',
        ),
      ).filter((el) => el.getClientRects().length);
    focusable()[0]?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0],
        last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    panel.addEventListener("keydown", trap);
    return () => {
      panel.removeEventListener("keydown", trap);
      previous?.focus();
    };
  }, []);
  return (
    <div className="overlay">
      <section
        className="modal"
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
      >
        <header>
          <h2 id={heading}>{title}</h2>
          <button
            type="button"
            aria-label="閉じる"
            disabled={locked}
            onClick={close}
          >
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
function Dir({
  label,
  value,
  set,
}: {
  label: string;
  value: string;
  set: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <button
        type="button"
        className="dir"
        onClick={async () => {
          const d = await folder();
          if (d) set(d);
        }}
      >
        <FolderOpen />
        {value || "フォルダーを選択"}
      </button>
      {value && (
        <button type="button" onClick={() => set("")}>
          解除
        </button>
      )}
    </label>
  );
}
export function Library({
  sessions,
  open,
  ingest,
  manage,
}: {
  sessions: Session[];
  open: (s: Session, rescan: boolean) => void;
  ingest: () => void;
  manage: (id: string) => void;
}) {
  const [q, query] = useState(""),
    [draft, set] = useState<Session>();
  const visible = sessions.filter(s => Object.values(s).join(" ").toLowerCase().includes(q.toLowerCase()));
  const empty = {
    id: "",
    name: "",
    date: "",
    root: "",
    deep: true,
    description: "",
    event: "",
    tags: "",
    round: "",
    gear: "",
    count: 0,
    updated: "",
  };
  return (
    <main className="library">
      <div className="shelf">
        <div className="title">
          <div>
            <em>LIBRARY</em>
            <h1>撮影セッション</h1>
          </div>
          <div className="row">
            <button type="button" onClick={ingest}>
              <FolderInput />
              取り込み
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => set(empty)}
            >
              <Plus />
              新規セッション
            </button>
          </div>
        </div>
        <StorageHint />
        {!sessions.length ? (
          <div className="welcome">
            <div className="stack">
              <Images size={56} />
            </div>
            <h2>最初の写真フォルダーを開く</h2>
            <p>
              元の写真は移動・変更せず、登録と評価をKomaSortDataに保存します。
            </p>
            <button
              type="button"
              className="primary"
              onClick={async () => {
                const root = await folder();
                if (root)
                  set({
                    ...empty,
                    root,
                    name: root.split(/[\\/]/).pop() || "撮影",
                  });
              }}
            >
              <FolderOpen />
              フォルダーを選択
            </button>
          </div>
        ) : (
          <>
            <input
              placeholder="名称・イベント・タグ・機材を検索"
              value={q}
              onChange={(e) => query(e.target.value)}
            />
            {!visible.length && <p role="status">条件に一致するセッションがありません。検索欄を空にして再確認してください。</p>}
            {visible.map((s) => (
                <div className="session" key={s.id}>
                  <button
                    type="button"
                    className="sessionName"
                    onClick={() => open(s, false)}
                  >
                    <FolderOpen />
                    <div>
                      <strong>{s.name}</strong>
                      <p>
                        {s.date} {s.event} {s.tags}　{s.root}
                      </p>
                    </div>
                  </button>
                  <small>
                    {s.partial && "読み込み未完了 · "}
                    {s.count} 枚<br />
                    更新 {new Date(s.updated).toLocaleString("ja")}
                  </small>
                  <button type="button" title="編集" onClick={() => set(s)}>
                    <Pencil />
                  </button>
                  <button
                    type="button"
                    title="容量の確認・セッションの削除"
                    aria-label={s.name + "の容量を管理"}
                    onClick={() => manage(s.id)}
                  >
                    <HardDrive />
                  </button>
                  <button type="button" onClick={() => open(s, false)}>
                    <ChevronRight />
                  </button>
                </div>
              ))}
          </>
        )}
        {draft && (
          <Modal
            title={draft.id ? "セッション編集" : "新規セッション"}
            close={() => set(undefined)}
          >
            {!draft.id && (
              <Dir
                label="写真フォルダー"
                value={draft.root}
                set={(root) =>
                  set({
                    ...draft,
                    root,
                    name: draft.name || root.split(/[\\/]/).pop() || "",
                  })
                }
              />
            )}
            {Object.entries({
              name: "名称",
              date: "撮影日",
              description: "説明",
              event: "イベント",
              round: "撮影回",
              tags: "タグ",
              gear: "機材",
            }).map(([k, v]) => (
              <label key={k}>
                {v}
                <input
                  type={k === "date" ? "date" : "text"}
                  value={String(draft[k as keyof Session])}
                  onChange={(e) => set({ ...draft, [k]: e.target.value })}
                />
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={draft.deep}
                onChange={(e) => set({ ...draft, deep: e.target.checked })}
              />
              サブフォルダーを含める
            </label>
            <button
              type="button"
              className="primary"
              disabled={!draft.name.trim() || !draft.root}
              onClick={async () => {
                const saved = await api<Session>("save", draft);
                set(undefined);
                open(saved, true);
              }}
            >
              保存してスキャン
            </button>
          </Modal>
        )}
      </div>
    </main>
  );
}
export const combo = (e: KeyboardEvent) =>
  [
    e.ctrlKey ? "ctrl" : "",
    e.altKey ? "alt" : "",
    e.shiftKey ? "shift" : "",
    e.key.toLowerCase(),
  ]
    .filter(Boolean)
    .join("+");
export function Preferences({
  settings,
  apply,
  ...pages
}: PageProps & {
  settings: Settings;
  apply: (s: Settings) => void;
}) {
  const [s, set] = useState(settings);
  return (
    <PreferencesPages {...pages}>
      <h3>表示と操作</h3>
      <label>
        テーマ
        <select
          aria-label="テーマ"
          value={s.theme}
          onChange={(e) => set({ ...s, theme: e.target.value })}
        >
          <option value="dark">ダーク</option>
          <option value="light">ライト</option>
        </select>
      </label>
      <label>
        キャッシュ上限（MiB）
        <input
          type="number"
          min="1"
          max="65536"
          value={s.limit}
          onChange={(e) => set({ ...s, limit: +e.target.value })}
        />
      </label>
      <label>
        連写間隔（秒）
        <input
          type="number"
          min="0"
          step=".1"
          max="60"
          value={s.threshold}
          onChange={(e) => set({ ...s, threshold: +e.target.value })}
        />
        連写グループの再計算時に適用
      </label>
      <label>
        <input
          type="checkbox"
          checked={s.auto}
          onChange={(e) => set({ ...s, auto: e.target.checked })}
        />
        評価後に次へ移動
      </label>
      <div className="row">
        <button
          type="button"
          onClick={async () => {
            const dir = await folder();
            if (dir) notify("保存済み " + (await api<string>("backup", dir)));
          }}
        >
          カタログをバックアップ
        </button>
      </div>
      <h3>表示対応</h3>
      <p>
        JPEG・PNGに対応。RAWは埋め込みJPEGを表示します。機種や形式によって表示できない場合があります。表示元の等倍は画面の物理ピクセル基準です。色の最終確認は現像ソフトで行ってください。
      </p>
      <details>
        <summary>ショートカットを変更</summary>
        {labels.map((label, i) => (
          <label key={label}>
            {label}
            <input
              readOnly
              value={s.keys[i] === " " ? "Space" : s.keys[i]}
              onKeyDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!["Shift", "Control", "Alt", "Meta"].includes(e.key))
                  set({
                    ...s,
                    keys: s.keys.map((v, j) =>
                      j === i ? combo(e.nativeEvent) : v,
                    ),
                  });
              }}
            />
          </label>
        ))}
        <button type="button" onClick={() => set({ ...s, keys })}>
          キーを初期値に戻す
        </button>
      </details>
      {new Set(s.keys).size !== s.keys.length && (
        <p>キーの重複を解消してください。</p>
      )}
      <button
        type="button"
        className="primary"
        disabled={new Set(s.keys).size !== s.keys.length}
        onClick={() => apply(s)}
      >
        設定を保存
      </button>
    </PreferencesPages>
  );
}
export function Editor({
  p,
  save,
}: {
  p: Photo;
  save: (v: Partial<Rating>) => void;
}) {
  const [color, c] = useState(p.color),
    [tags, t] = useState(p.tags),
    [note, n] = useState(p.note);
  return (
    <>
      <label>
        色ラベル
        <select value={color} onChange={(e) => c(e.target.value)}>
          {["", "赤", "黄", "緑", "青", "紫"].map((v) => (
            <option key={v} value={v}>
              {v || "なし"}
            </option>
          ))}
        </select>
      </label>
      <label>
        タグ
        <input value={tags} onChange={(e) => t(e.target.value)} />
      </label>
      <label>
        メモ
        <textarea value={note} onChange={(e) => n(e.target.value)} />
      </label>
      <button
        type="button"
        className="primary"
        onClick={() => save({ color, tags, note })}
      >
        保存
      </button>
    </>
  );
}
const xmpRetryNotice = "中断後も処理中のXMPが保存されることがあります。再実行すると別名のXMPが追加されることがあります。先に出力済みのXMPとバックアップを確認してください。未処理分だけを自動で再開する機能ではありません。";

export function Output({
  ingest,
  s,
  all,
  filtered,
  chosen,
}: {
  ingest: boolean;
  s?: Session;
  all: Photo[];
  filtered: Photo[];
  chosen: Photo[];
}) {
  const [root, r] = useState(""),
    [dest, d] = useState(""),
    [backup, b] = useState(""),
    [sub, u] = useState(""),
    [name, n] = useState("KomaSort"),
    [mode, m] = useState(ingest ? "ingest" : "copy"),
    [scope, set] = useState(chosen.length ? "選択" : "採用"),
    [rename, rn] = useState(false),
    [absolute, abs] = useState(false),
    [original, orig] = useState(false),
    [size, sz] = useState(2048),
    [quality, qu] = useState(85),
    [plan, show] = useState<Plan>(),
    [logs, log] = useState<string[]>(),
    [diff, changes] = useState<
      { id: string; name: string; old: number; stars: number }[]
    >([]),
    [enabled, enable] = useState(false);
  const list =
    scope === "選択"
      ? chosen
      : scope === "表示条件"
        ? filtered
        : scope === "採用"
          ? all.filter((p) => p.status === 1)
          : all;
  const items =
    mode === "xmp"
      ? list.filter((p) => raw(p.ext))
      : mode === "sns"
        ? list.filter((p) => ["JPEG", "PNG"].includes(p.ext))
        : list;
  const ids = items.map((p) => p.id);
  const text = ["csv", "list"].includes(mode);
  const [event, ev] = useState(""),
    [day, daySet] = useState("");
  if (logs)
    return (
      <>
        <h3>処理ログ（{logs.length} 行）</h3>
        <p>行数や進捗は成功件数ではありません。各行の保存結果・スキップ・失敗と「中断・未処理」を確認してください。中断しても保存済みのファイルは残ります。</p>
        {mode === "xmp" && <p className="xmp-caution">{xmpRetryNotice}</p>}
        <pre>{logs.join("\n")}</pre>
        <button
          type="button"
          onClick={() => {
            show(undefined);
            log(undefined);
          }}
        >
          条件に戻る・再試行
        </button>
      </>
    );
  if (plan)
    return (
      <>
        <h3>出力前の確認</h3>
        {mode === "xmp" && <p className="xmp-caution">{xmpRetryNotice}</p>}
        <p>
          {plan.root} → {plan.sub}
        </p>
        {plan.dest.map((v, i) => (
          <p key={v}>
            {v}　空き {mb(plan.free[i])}{" "}
            {plan.bytes > plan.free[i] && "容量不足の可能性"}
          </p>
        ))}
        <strong>
          {plan.files.length} 件・元データ {mb(plan.bytes)}
        </strong>
        <p>コピー・出力対象外 {plan.problems.length} 件（コピーされません）</p>
        {!!plan.problems.length && <pre>{plan.problems.map((rel) => `${rel}  [${rel.match(/\.[^./\\]+$/)?.[0] || "拡張子なし／フォルダー"}]`).join("\n")}</pre>}
        <details>
          <summary>ファイル一覧</summary>
          <pre>
            {plan.files.map((f) => f.rel + "  " + mb(f.size)).join("\n")}
          </pre>
        </details>
        <p>
          {mode === "xmp"
            ? "星の差分・既存設定を保持"
            : "同名 " +
              plan.conflicts.length +
              " 件 ／ 内容一致はスキップ、異なる場合は" +
              (rename ? "別名で保存" : "該当ファイルを中止")}
        </p>
        <pre>{plan.conflicts.join("\n")}</pre>
        <div className="row">
          <button type="button" onClick={() => show(undefined)}>
            戻る
          </button>
          <button
            type="button"
            className="primary"
            disabled={!plan.files.length}
            onClick={async () => {
              const result = await api<string[]>("execute");
              if (result) log(result);
              else show(undefined);
            }}
          >
            確認して実行
          </button>
        </div>
      </>
    );
  return (
    <>
      {ingest ? (
        <>
          <Dir label="コピー元" value={root} set={r} />
          <label>
            撮影日
            <input
              type="date"
              value={day}
              onChange={(e) => daySet(e.target.value)}
            />
            イベント
            <input value={event} onChange={(e) => ev(e.target.value)} />
          </label>
          <button
            type="button"
            onClick={() =>
              u(
                [day || "日付不明", event]
                  .filter(Boolean)
                  .join("_")
                  .replace(/[\\/:*?"<>|]/g, "_"),
              )
            }
          >
            保存先フォルダー名を生成
          </button>
        </>
      ) : (
        <>
          <label>
            対象
            <select
              value={scope}
              onChange={(e) => {
                set(e.target.value);
                changes([]);
              }}
            >
              {["選択", "表示条件", "採用", "全件"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>{" "}
            {items.length} / {list.length} 件
          </label>
          <label>
            形式
            <select
              value={mode}
              onChange={(e) => {
                m(e.target.value);
                changes([]);
                enable(false);
              }}
            >
              <option value="copy">原本のコピー</option>
              <optgroup label="テスト中の機能">
              {Object.entries({
                csv: "選別結果 CSV",
                list: "ファイル一覧 TXT",
                sns: "SNS用 JPEG（JPEG・PNGのみ）",
                xmp: "RAW用 XMP（試験）",
              }).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
              </optgroup>
            </select>
          </label>
          {mode === "csv" && (
            <label>
              <input
                type="checkbox"
                checked={original}
                onChange={(e) => orig(e.target.checked)}
              />
              原文保持（数式保護を無効化）
            </label>
          )}
          {mode === "list" && (
            <label>
              <input
                type="checkbox"
                checked={absolute}
                onChange={(e) => abs(e.target.checked)}
              />
              絶対パスで出力（既定は相対）
            </label>
          )}
          {mode === "sns" && (
            <>
              <p>EXIFを除去します。RAWは対象外です。</p>
              <label>
                長辺 px
                <input
                  type="number"
                  value={size}
                  onChange={(e) => sz(+e.target.value)}
                />
                品質
                <input
                  type="number"
                  value={quality}
                  onChange={(e) => qu(+e.target.value)}
                />
              </label>
            </>
          )}
          {mode === "xmp" && (
            <>
              <p>
                Lightroom Classic 互換性は未確認。星 0〜5
                のみを別フォルダーに出力します。採否は連携しません。出力先にXMPがあればその内容を元にバックアップと別名XMPを作成し、既存ファイルを保持します。別名XMPの反映は手動確認が必要です。
              </p>
              <button
                type="button"
                onClick={async () => {
                  const v = await api<typeof diff>("ratings", ids);
                  changes(v);
                  if (!v.length) notify("差分なし");
                }}
              >
                元フォルダーのXMPと星を照合
              </button>
              {diff.map((x) => (
                <label key={x.id}>
                  {x.name} ★{x.old} → ★{x.stars}
                  <button
                    type="button"
                    onClick={async () => {
                      await api("change", s!.id, [
                        { id: x.id, value: { stars: x.stars } },
                      ]);
                      changes(diff.filter((v) => v !== x));
                      notify("カタログに反映しました");
                    }}
                  >
                    この星を採用
                  </button>
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => enable(e.target.checked)}
                />
                今回のみ試験出力を有効化
              </label>
              <p className="xmp-caution">{xmpRetryNotice}</p>
            </>
          )}
        </>
      )}
      <Dir label="保存先" value={dest} set={d} />
      {text ? (
        <label>
          ファイル名
          <input value={name} onChange={(e) => n(e.target.value)} />
          {mode === "csv" ? ".csv" : ".txt"}
        </label>
      ) : (
        <label>
          サブフォルダー
          <input
            placeholder="省略可"
            value={sub}
            onChange={(e) => u(e.target.value)}
          />
        </label>
      )}
      {ingest && <Dir label="予備の保存先" value={backup} set={b} />}
      {["copy", "ingest", "sns"].includes(mode) && (
        <label>
          <input
            type="checkbox"
            checked={rename}
            onChange={(e) => rn(e.target.checked)}
          />
          同名で内容が異なる場合は別名で保存
        </label>
      )}
      <button
        type="button"
        className="primary"
        disabled={
          !dest ||
          (ingest ? !root : !items.length) ||
          (mode === "xmp" && !enabled)
        }
        onClick={async () => {
          if (text) {
            if (
              await api<boolean>("export", dest, mode, ids, {
                name,
                absolute,
                original,
              })
            )
              notify("出力しました");
          } else
            show(
              await api<Plan>("plan", {
                root,
                action: mode,
                ids,
                dest: [dest, backup].filter(Boolean),
                sub,
                rename,
                size,
                quality,
              }),
            );
        }}
      >
        内容を確認
      </button>
    </>
  );
}
export function Analysis({
  items,
  sessions,
  s,
  condition,
}: {
  items: Photo[];
  sessions: Session[];
  s: Session;
  condition: string;
}) {
  const [metric, m] = useState(0),
    [step, set] = useState(50),
    [unit, u] = useState(0),
    [other, o] = useState(""),
    [second, load] = useState<Photo[]>([]);
  useEffect(() => {
    let live = true;
    if (other)
      api<Photo[]>("photos", other).then((v) => {
        if (live) load(v);
      });
    return () => {
      live = false;
    };
  }, [other]);
  const units = [
    "ファイル",
    "同名・関連ペアを1カット（RAW優先）",
    "連写を1組（代表優先）",
  ];
  const reports = [
    { name: s.name, condition, items },
    ...(other
      ? [
          {
            name: sessions.find((x) => x.id === other)!.name,
            items: second,
            condition: "全件",
          },
        ]
      : []),
  ].map((v) => ({ ...v, ...stats(v.items, metric, Math.max(1, step), unit) }));
  const pct = (n: number, total: number) =>
    total ? ((n / total) * 100).toFixed(1) + "%" : "—";
  return (
    <>
      <div className="row">
        <select value={metric} onChange={(e) => m(+e.target.value)}>
          {metrics.map((v, i) => (
            <option key={v} value={i}>
              {v}
            </option>
          ))}
        </select>
        {metric === 0 && (
          <label>
            区間 mm（上端未満）
            <input
              style={{ width: 64 }}
              type="number"
              min={1}
              value={step}
              onChange={(e) => set(+e.target.value)}
            />
          </label>
        )}
      </div>
      <label>
        集計単位
        <select value={unit} onChange={(e) => u(+e.target.value)}>
          {units.map((v, i) => (
            <option key={v} value={i}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        比較先
        <select value={other} onChange={(e) => o(e.target.value)}>
          <option value="">なし</option>
          {sessions
            .filter((x) => x.id !== s.id)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}（全件）
              </option>
            ))}
        </select>
      </label>
      {reports.map((r) => (
        <div key={r.name + r.condition}>
          <h3>
            {r.name} ・ {r.total} 件
          </h3>
          <small>{r.condition}</small>
          <p>
            採用 {r.accepted} / 評価済み {r.rated}（{pct(r.accepted, r.rated)}
            ）　未評価 {r.total - r.rated}
          </p>
          <small>
            全体の構成比 ／ 採用内の構成比 ／ 区間内採用率（評価済み分母）
          </small>
          {r.rows.map((row) => (
            <div className="bars" key={row.key}>
              <strong>{row.key}</strong>
              <span>
                {row.n} 件 {pct(row.n, r.total)} ／ {row.counts[1]} 件{" "}
                {pct(row.counts[1], r.accepted)} ／ {row.counts[1]}÷
                {row.n - row.counts[0]}{" "}
                {pct(row.counts[1], row.n - row.counts[0])}
              </span>
              <div style={{ width: pct(row.n, r.total) }} />
              <div
                style={{
                  width: r.accepted ? pct(row.counts[1], r.accepted) : 0,
                }}
              />
            </div>
          ))}
        </div>
      ))}
      <button
        type="button"
        onClick={async () => {
          const dir = await folder();
          if (
            dir &&
            (await api<boolean>(
              "export",
              dir,
              "report",
              [
                [
                  "日時",
                  "セッション",
                  "条件",
                  "単位",
                  metrics[metric],
                  "全件",
                  ...states,
                ],
                ...reports.flatMap((r) =>
                  r.rows.map((row) => [
                    new Date().toISOString(),
                    r.name,
                    r.condition,
                    units[unit],
                    row.key,
                    row.n,
                    ...row.counts,
                  ]),
                ),
              ],
              { name: "ShotStats-" + Date.now() },
            ))
          )
            notify("出力しました");
        }}
      >
        分析CSVを出力
      </button>
      <button
        type="button"
        onClick={async () => {
          const dir = await folder();
          const data = reports.map(
            ({ name, condition, total, accepted, rows }) => ({
              name,
              condition,
              total,
              accepted,
              rows,
            }),
          );
          if (
            dir &&
            (await api<boolean>("export", dir, "graph", data, {
              name: "ShotStats-" + Date.now(),
              unit: units[unit],
              metric: metrics[metric],
            }))
          )
            notify("グラフを出力しました");
        }}
      >
        グラフを出力（SVG）
      </button>
    </>
  );
}
