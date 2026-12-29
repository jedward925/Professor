import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('bridge', {
  call: (method: string, args: unknown[]) => ipcRenderer.invoke('api', method, args),
  native: (method: string, args: unknown[]) => ipcRenderer.invoke('native', method, args),
  on: (fn: (e: unknown) => void) => { ipcRenderer.on('event', (_, e) => fn(e)) },
  onMenu: (fn: (cmd: string) => void) => { ipcRenderer.on('menu', (_, cmd) => fn(cmd)) },
})
