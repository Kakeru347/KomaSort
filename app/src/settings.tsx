import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { HardDrive, ExternalLink, Copy, Search, Trash2, ChevronRight } from "./icons";
import { api } from "./api";
import type { Session } from "./model";

export type PageProps = {
  sessions: Session[];
  manageId: string;
  activeId?: string;
  bytes: number;
  busy: boolean;
  cleaning: boolean;
  setCleaning: (value: boolean) => void;
  cleaned: (sid?: string) => Promise<void>;
};

type ProductInfo = {
  version: string;
  dataPath: string;
  freeBytes: number | null;
  github: string;
  website: string;
};
type Notice = { id: string; name: string; version: string; license: string };

function describe(error: unknown) {
  return error instanceof Error ? error.message : "処理に失敗しました。";
}

function capacity(bytes: number | null) {
  if (bytes == null || !Number.isFinite(bytes)) return "計測不可";
  if (bytes < 1024) return `${bytes.toLocaleString("ja")} B`;
  const unit = Math.min(4, Math.floor(Math.log2(bytes) / 10));
  return (
    (bytes / 1024 ** unit).toFixed(1) +
    " " +
    ["B", "KiB", "MiB", "GiB", "TiB"][unit]
  );
}

function useProductInfo() {
  const [info, set] = useState<ProductInfo>();
  const [error, fail] = useState("");
  useEffect(() => {
    let current = true;
    api<ProductInfo>("productInfo").then(
      (v) => {
        if (current) set(v);
      },
      (e) => {
        if (current) fail(describe(e));
      },
    );
    return () => {
      current = false;
    };
  }, []);
  return { info, error };
}

export function StorageHint() {
  const { info, error } = useProductInfo();
  return (
    <div className="storage-hint">
      <HardDrive size={18} aria-hidden="true" />
      <p>保存先　{error || info?.dataPath || "確認中…"}</p>
      {info && <strong>空き {capacity(info.freeBytes)}</strong>}
    </div>
  );
}

const pages = ["一般", "ストレージ", "ライセンス", "製品情報"];
export function PreferencesPages({
  children,
  ...props
}: PageProps & { children: ReactNode }) {
  const [page, select] = useState(props.manageId ? 1 : 0);
  return (
    <>
      <nav className="prefs-menu" aria-label="設定の分類">
        {pages.map((name, i) => (
          <button
            type="button"
            key={name}
            className={page === i ? "on" : ""}
            aria-pressed={page === i}
            disabled={props.cleaning}
            onClick={() => select(i)}
          >
            {name}
          </button>
        ))}
      </nav>
      <div className="prefs-body" key={page}>
        {page === 0 && children}
        {page === 1 && <Storage {...props} />}
        {page === 2 && <Notices />}
        {page === 3 && <About />}
      </div>
    </>
  );
}

function About() {
  const { info, error } = useProductInfo();
  const [message, inform] = useState("");
  if (!info) return <p role="status">{error || "製品情報を確認中…"}</p>;
  async function link(op: "openLink" | "copyLink", id: "github" | "website") {
    inform("");
    try {
      await api(op, id);
      inform(
        op === "openLink"
          ? "既定のブラウザーにURLを送りました。"
          : "URLをコピーしました。",
      );
    } catch {
      inform(
        op === "openLink"
          ? "開けませんでした。URLをコピーしてブラウザーで開いてください。"
          : "URLを選択してコピーしてください。",
      );
    }
  }
  return (
    <>
      <div className="about-heading">
        <img src="icon.png" alt="" className="product-logo" width={38} height={38} />
        <div>
          <strong>KomaSort</strong>
          <p>バージョン {info.version}　·　作成者 LaboxWorks</p>
        </div>
      </div>
      <p>
        JPEG・PNGと、埋め込みJPEGを含むRAWの写真選別・比較ツール。原本をそのままに、評価や選別結果をカタログに記録します。
      </p>
      <p>本アプリは未署名のため、起動時にWindowsの警告が表示される場合があります。動作確認はWindows 11 x64環境で行っています。他のOS・環境での動作は未検証です。</p>
      <h3>関連リンク</h3>
      {(["github", "website"] as const).filter((id) => info[id]).map((id) => {
        const name = id === "github" ? "GitHub" : "LaboxWorks";
        return (
          <div className="product-link" key={id}>
            <div>
              <strong>
                {name} · {id === "github" ? "公開ソース" : "公式サイト"}
              </strong>
              <p>{info[id]}</p>
            </div>
            <button
              type="button"
              disabled={!info[id]}
              aria-label={`${name}を開く`}
              onClick={() => link("openLink", id)}
            >
              <ExternalLink />
              開く
            </button>
            <button
              type="button"
              disabled={!info[id]}
              aria-label={`${name}のURLをコピー`}
              onClick={() => link("copyLink", id)}
            >
              <Copy />
              コピー
            </button>
          </div>
        );
      })}
      <p role="status">
        {message || "「開く」を押すと既定のブラウザーを起動します。"}
      </p>
    </>
  );
}

function Notices() {
  const [notices, setNotices] = useState<Notice[]>();
  const [error, fail] = useState("");
  const [query, search] = useState("");
  const [id, select] = useState("");
  useEffect(() => {
    api<Notice[]>("licenses").then(setNotices, (e) => fail(describe(e)));
  }, []);
  if (!notices) return <p role="status">{error || "ライセンスを確認中…"}</p>;
  const needle = query.toLowerCase().trim();
  const matches = notices.filter((n) =>
    [n.name, n.version, n.license].join(" ").toLowerCase().includes(needle),
  );
  const active = matches.find((n) => n.id === id) || matches[0];
  return (
    <>
      <div className="notice-filter">
        <div className="search">
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label="ライセンスを検索"
            placeholder="名称・バージョン・ライセンス名"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              select("");
            }}
          />
        </div>
        <small>
          {matches.length} / {notices.length} 件
        </small>
      </div>
      {active ? (
        <div className="notice-columns">
          <section className="notice-list" aria-label="ライセンス一覧">
            {matches.map((n) => (
              <button
                type="button"
                key={n.id}
                className={n.id === active.id ? "on" : ""}
                aria-pressed={n.id === active.id}
                onClick={() => select(n.id)}
              >
                <strong>
                  {n.name} {n.version}
                </strong>
                <small>{n.license}</small>
              </button>
            ))}
          </section>
          <NoticeBody key={active.id} entry={active} />
        </div>
      ) : (
        <p role="status">一致するライセンスがありません。</p>
      )}
    </>
  );
}

// Only request the selected document. Chromium notices can be several MiB.
function NoticeBody({ entry }: { entry: Notice }) {
  const [text, set] = useState("文書を読み込み中…");
  useEffect(() => {
    let current = true;
    api<string>("licenseText", entry.id).then(
      (body) => {
        if (current) set(body || "文書がありません。");
      },
      (e) => {
        if (current) set(describe(e));
      },
    );
    return () => {
      current = false;
    };
  }, [entry.id]);
  return (
    <div className="notice-document">
      <h3>
        {entry.name} {entry.version}
      </h3>
      <p>{entry.license}</p>
      <textarea
        className="notice-text"
        aria-label={`${entry.name}のライセンス原文`}
        readOnly
        value={text}
      />
    </div>
  );
}

type Usage = { bytes: number; shared: number; unknown: number };
type Cleanup = { removed: number; remaining: number; failed: number };
type Action = "cache" | "session";

function Storage({
  sessions,
  activeId,
  manageId,
  bytes,
  busy,
  cleaning,
  setCleaning,
  cleaned,
}: PageProps) {
  const [sid, choose] = useState(manageId || activeId || sessions[0]?.id || "");
  const target = sessions.find((s) => s.id === sid);
  const [usage, measure] = useState<Usage>();
  const [pending, setPending] = useState(0);
  const [action, confirm] = useState<Action>();
  const [result, report] = useState<{ title: string; stats: Cleanup }>();
  const [error, fail] = useState("");
  const [revision, reload] = useState(0);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const startButton = useRef<HTMLButtonElement | null>(null);
  const advertised = usage ? capacity(usage.bytes - usage.shared) : "—";

  // biome-ignore lint/correctness/useExhaustiveDependencies: retry or cleanup invalidates the same session's measurement.
  useEffect(() => {
    measure(undefined);
    let current = true;
    const onFailure = (e: unknown) => {
      if (current) fail(describe(e));
    };
    api<number>("pendingCleanup").then((n) => {
      if (current) setPending(n);
    }, onFailure);
    if (sid && !busy) {
      api<Usage>("usage", sid).then((v) => {
        if (current) measure(v);
      }, onFailure);
    }
    return () => {
      current = false;
    };
  }, [sid, busy, revision]);
  useLayoutEffect(() => {
    if (action) cancelButton.current?.focus();
    else if (result || error) feedback.current?.focus();
    else startButton.current?.focus();
  }, [action, result, error]);

  async function execute() {
    if (
      cleaning ||
      busy ||
      (action && (!target || !usage)) ||
      (!action && !pending)
    )
      return;
    setCleaning(true);
    fail("");
    report(undefined);
    const title =
      action === "session"
        ? "セッションを削除しました"
        : action
          ? "キャッシュの整理結果"
          : "再試行の結果";
    try {
      const stats = action
        ? await api<Cleanup>("cleanup", sid, action)
        : await api<Cleanup>("retryCleanup");
      if (action === "session") choose("");
      report({
        title: target && action ? `${title} · ${target.name}` : title,
        stats,
      });
      await cleaned(action ? sid : undefined);
    } catch (e) {
      fail(describe(e));
      // A file deletion failure may follow a successful catalog transaction.
      await cleaned(action === "session" ? sid : undefined).catch(() => {});
    } finally {
      measure(undefined);
      confirm(undefined);
      reload((v) => v + 1);
      setCleaning(false);
    }
  }

  if (action && target)
    return (
      <div className="cleanup-confirm">
        <h3>
          {action === "session"
            ? "セッションを削除しますか？"
            : "キャッシュのみ削除しますか？"}
        </h3>
        <p><strong>元の写真ファイルは削除されません。</strong></p>
        <div>
          <strong>
            {target.name}　·　{target.count} 枚
          </strong>
          <p>{target.root}</p>
        </div>
        {action === "session" ? (
          <strong className="danger-text">
            このセッションの登録、評価、メモ、編集履歴と専用キャッシュを削除します。元に戻せません。
          </strong>
        ) : (
          <p>
            サムネイルとプレビューは次に開いたときに再生成します。登録・評価・設定は残ります。
          </p>
        )}
        <p>
          削除見込み {advertised}
          。原本・出力ファイル・他のセッションと共有するキャッシュは残ります。
        </p>
        {sid === activeId && (
          <p>開いているセッションを閉じて一覧に戻ります。</p>
        )}
        <div className="row">
          <button
            type="button"
            ref={cancelButton}
            disabled={cleaning}
            onClick={() => confirm(undefined)}
          >
            キャンセル
          </button>
          <button
            type="button"
            className={action === "session" ? "danger" : "primary"}
            disabled={cleaning || busy}
            onClick={execute}
          >
            {cleaning ? "削除中…" : "削除を実行"}
          </button>
        </div>
      </div>
    );

  return (
    <>
      <StorageHint key={revision} />
      <p>
        全セッションのキャッシュ　{capacity(bytes)}
        。設定・評価は同じ保存先のカタログに記録します。
      </p>
      {(error || result) && (
        <div
          ref={feedback}
          tabIndex={-1}
          className="cleanup-result"
          role="status"
        >
          {result && (
            <>
              <strong>{result.title}</strong>
              <p>
                削除済み {capacity(result.stats.removed)}　対象の残量{" "}
                {capacity(result.stats.remaining)}　失敗 {result.stats.failed}{" "}
                件
              </p>
              {!!result.stats.failed && (
                <p>
                  計測できないファイルは残量に含みません。ファイルの使用状態とアクセス権を確認してください。
                </p>
              )}
            </>
          )}
          {error && <p className="danger-text">{error}</p>}
        </div>
      )}
      {pending > 0 && (
        <div className="row">
          <p>削除済みセッションの未処理キャッシュ {pending} 件</p>
          <button type="button" disabled={busy || cleaning} onClick={execute}>
            再試行
          </button>
        </div>
      )}
      {!!error && (
        <button
          type="button"
          disabled={cleaning || busy}
          onClick={() => {
            fail("");
            measure(undefined);
            reload((v) => v + 1);
          }}
        >
          容量を再確認
        </button>
      )}
      <h3>セッション別の整理</h3>
      {!sessions.length ? (
        <p>登録されたセッションはありません。</p>
      ) : (
        <>
          <label>
            対象セッション
            <select
              aria-label="対象セッション"
              disabled={cleaning}
              value={target?.id || ""}
              onChange={(e) => {
                choose(e.target.value);
                measure(undefined);
                report(undefined);
                fail("");
              }}
            >
              <option value="" disabled>
                選択してください
              </option>
              {sessions.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}（{s.count} 枚）
                </option>
              ))}
            </select>
          </label>
          {target && (
            <>
              <p className="storage-path">{target.root}</p>
              {busy ? (
                <p role="status">実行中の処理が終わると整理できます。</p>
              ) : usage ? (
                <>
                  <dl className="storage-figures">
                    <div>
                      <dt>キャッシュ</dt>
                      <dd>{capacity(usage.bytes)}</dd>
                    </div>
                    <div>
                      <dt>うち共有分</dt>
                      <dd>{capacity(usage.shared)}</dd>
                    </div>
                    <div>
                      <dt>削除見込み</dt>
                      <dd>{advertised}</dd>
                    </div>
                  </dl>
                  {!!usage.unknown && (
                    <p className="danger-text">
                      確認できないファイルが {usage.unknown}{" "}
                      件あります。これらは削除せず、セッションの削除も保留します。
                    </p>
                  )}
                  <p>
                    元の写真ファイルは削除されません。キャッシュのみの削除では登録・評価・メモ・履歴が残ります。セッション削除ではそれらと専用キャッシュを削除し、取り消せません。出力済みファイルはどちらの操作でも残ります。
                  </p>
                  <div className="row">
                    <button
                      type="button"
                      className="primary"
                      disabled={cleaning || usage.bytes <= usage.shared}
                      onClick={(e) => {
                        startButton.current = e.currentTarget;
                        confirm("cache");
                      }}
                    >
                      キャッシュのみ削除
                      <ChevronRight />
                    </button>
                    <button
                      type="button"
                      className="danger-text"
                      disabled={cleaning || !!usage.unknown}
                      onClick={(e) => {
                        startButton.current = e.currentTarget;
                        confirm("session");
                      }}
                    >
                      <Trash2 />
                      セッションを削除
                    </button>
                  </div>
                </>
              ) : (
                !error && <p role="status">容量を確認中…</p>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
