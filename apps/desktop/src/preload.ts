// Runs in the page's sandbox: gives the Wallmap page two native dialogs and nothing else.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("wallmapDesktop", {
  chooseNewWall: (name: string): Promise<string | null> => ipcRenderer.invoke("wallmap:choose-new-wall", String(name)),
  chooseWallFile: (): Promise<string | null> => ipcRenderer.invoke("wallmap:choose-wall-file"),
});
