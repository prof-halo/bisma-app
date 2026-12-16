const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("bismaDesktop", { focus: () => ipcRenderer.send("focus-window") });
