import type { Task } from "./model";
declare global {
  interface Window {
    komasort: {
      call: (
        op: string,
        ...args: unknown[]
      ) => Promise<{ data: unknown; error?: string }>;
      onTask: (f: (v: Task | null) => void) => void;
    };
  }
}
export async function api<T = void>(
  op: string,
  ...args: unknown[]
): Promise<T> {
  const res = await window.komasort.call(op, ...args);
  if (res.error) throw Error(res.error);
  return res.data as T;
}
export function notify(text: string) {
  window.dispatchEvent(new CustomEvent("toast", { detail: text }));
}
window.addEventListener("unhandledrejection", (e) => {
  e.preventDefault();
  notify(e.reason?.message || "処理に失敗しました");
});
export async function folder() {
  return api<string>("folder");
}
export const mb = (n: number) => (n / 1048576).toFixed(1) + " MiB";
