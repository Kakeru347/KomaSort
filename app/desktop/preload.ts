import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("komasort", {
  call: (op: string, ...args: unknown[]) =>
    ipcRenderer.invoke("komasort", op, ...args),
  onTask: (fn: (v: unknown) => void) =>
    ipcRenderer.on("progress", (_, v) => fn(v)),
});
