const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ahDesktop', {
  platform: process.platform,
  isDesktop: true,
  appVersion: process.env.npm_package_version || '1.0.0',
  send: (channel, data) => {
    const valid = ['app:notify', 'app:minimize', 'app:maximize', 'app:close'];
    if (valid.includes(channel)) ipcRenderer.send(channel, data);
  }
});
