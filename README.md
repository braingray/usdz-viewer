# USDZ Viewer

Launch **USDZ Viewer** from Start for an empty window. Double-click a USDZ file to open it directly. You can also drop a model onto the viewer or press **Ctrl+O**. The viewer loads the built-in camera only when you choose **Help → Open sample model**.

## Windows installation

Run `dist\USDZViewer-Setup.msi` to install for the current user. The installer places the app in `%LOCALAPPDATA%\Programs\USDZ Viewer`, adds a Start menu shortcut and registers it for the `.usdz` extension. If another app already handles USDZ, you can select USDZ Viewer under **Settings → Apps → Default apps**. Remove the viewer under **Settings → Apps → Installed apps**.

The standalone `dist\USDZ Viewer.exe` can also run directly on x64 Windows with Microsoft Edge WebView2 Runtime and WebGL 2 support. The viewer uses local data and accepts uncompressed USDZ packages up to 1 GiB. Complex USD composition, custom materials and some animation features may render differently from the authoring app.

## Controls

| Action | Input |
| --- | --- |
| Orbit | Left drag |
| Pan | Right drag |
| Zoom | Mouse wheel or pinch |
| Align to an axis | Click an axis handle |
| Reset view | F |
| Toggle grid | G |
| Auto-rotate | R |
| Full screen | F11 |
| Help | F1 |

## Build and test

Use Windows x64, .NET 10 SDK, Node.js 24 and npm. From the project root, run these commands in PowerShell.

```powershell
npm ci
npm test
dotnet run --project tests/Smoke.csproj -c Release
dotnet run --project tests/Smoke.csproj -c Release --no-build -- (Resolve-Path -LiteralPath 'tests\Pyramid.usdz').Path
dotnet publish src/UsdzViewer.csproj -c Release --output dist
```

To build the installer, install WiX once in the project tools directory. WiX 4 uses the .NET 6 runtime.

```powershell
dotnet tool install wix --version 4.0.6 --tool-path .scratch/wix
.\.scratch\wix\wix.exe build installer\Viewer.wxs -arch x64 -pdbtype none -out dist\USDZViewer-Setup.msi
```

For a new installer release, increase the project version in `src/UsdzViewer.csproj` before publishing. Keep the MSI upgrade code stable.
