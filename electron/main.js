/* ============================================================
   electron/main.js – start Mapping als zelfstandige Windows-app
   Laadt dezelfde index.html als de browser-versie.
   ============================================================ */
'use strict';

const { app, BrowserWindow, shell } = require('electron');
const path = require('path');

app.setName('Mapping');
app.setAppUserModelId('nl.mapping.portable');

function createWindow() {
  const win = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 720,
    minHeight: 480,
    title: 'Mapping – Portable kaartsoftware',
    backgroundColor: '#0f141c',
    show: false,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, '..', 'index.html'));

  // Externe links (kaartbronnen, zoeken) openen in de standaardbrowser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
