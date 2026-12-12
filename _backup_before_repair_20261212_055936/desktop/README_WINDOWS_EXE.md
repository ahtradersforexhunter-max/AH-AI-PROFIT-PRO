# AH TRADING — Windows Desktop App (`.exe`)

This folder contains the Electron + `electron-builder` desktop wrapper for **AH TRADING**.

## Output Installers
Building on Windows (`x64`) produces:
- `desktop/dist/AH TRADING Setup.exe` (NSIS installer with Desktop shortcut, Start Menu shortcut, install directory picker, and uninstaller)
- `desktop/dist/AH TRADING Portable.exe` (standalone portable binary)

## Prerequisites (Windows 10/11 x64)
1. Node.js 20+ installed.
2. Root web app dependencies installed & built (`npm install && npm run build`).

## Build Steps on Windows
From the repository root:

```powershell
npm install
npm run build
cd desktop
npm install
npm run build:win
```

The installer will be generated at:
`desktop/dist/AH TRADING Setup.exe`

## Automated CI Build
GitHub Actions workflow `.github/workflows/build-windows-exe.yml` automatically builds `AH TRADING Setup.exe` and `AH TRADING Portable.exe` on `windows-latest` and uploads them as workflow artifacts.

## Local Persistence in Desktop Mode
When packaged on Windows, persistent terminal store data (`.data/store.json`, Remember-Me hashed tokens, VIP membership state, custom layouts, signals, and uploads) is stored inside `%APPDATA%\AH TRADING\ah-data` via `AH_DATA_DIR`, so updates and installations inside `Program Files` never overwrite or fail due to permissions.
