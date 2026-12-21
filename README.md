# USDZ Viewer for Windows

![USDZ Viewer displaying an orange camera model with its textures and on-screen controls](docs/usdz-viewer.png)

## Features

- View USDZ models locally with textures and animation playback.
- Switch between material, clay and wireframe views.
- Align to an axis, toggle the grid or auto-rotate in full screen.

## Run from source

Requires Windows x64, the .NET 10 SDK, Node.js 24 and WebView2 Runtime.

```powershell
npm ci
dotnet run --project src/UsdzViewer.csproj -c Release
```

## Controls

- Drop a `.usdz` file into the window or press **Ctrl+O**.
- Drag to orbit, right-drag to pan and scroll to zoom.
- Press **F** to reset the view or **F1** for help.

<details>
<summary>Build the Windows installer</summary>

After `npm ci`, run the following in PowerShell. WiX 4 requires the .NET 6 runtime.

```powershell
dotnet publish src/UsdzViewer.csproj -c Release --output dist
dotnet tool install wix --version 4.0.6 --tool-path .scratch/wix
.\.scratch\wix\wix.exe build installer\Viewer.wxs -arch x64 -pdbtype none -out dist\USDZViewer-Setup.msi
```

Run `dist\USDZViewer-Setup.msi` to install the viewer and register it for `.usdz` files.

</details>
