using System.Reflection;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace UsdzViewer;

internal sealed class ViewerWindow : Form
{
    private const string Origin = "https://viewer.invalid/";
    private const string Page = Origin + "index.html";
    private const long MaxBytes = 1L << 30;
    private readonly WebView2 view = new() { Dock = DockStyle.Fill };
    private readonly string? initialPath;
    private Rectangle windowedBounds;
    private FormWindowState windowedState;
    private bool reading;

    public ViewerWindow(string? path)
    {
        initialPath = path;
        Text = "USDZ Viewer";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        var work = Screen.FromPoint(Cursor.Position).WorkingArea;
        var scale = DeviceDpi / 96f;
        Size = new Size(Math.Min((int)(1220 * scale), work.Width - 48),
                        Math.Min((int)(830 * scale), work.Height - 48));
        MinimumSize = new Size((int)(520 * scale), (int)(400 * scale));
        BackColor = view.DefaultBackgroundColor = Color.FromArgb(240, 243, 248);
        Controls.Add(view);
        Shown += StartViewer;
    }

    private async void StartViewer(object? sender, EventArgs args)
    {
        try
        {
            // The test host and the viewer can run at once without sharing a WebView2 profile.
            string profile = Path.Combine(Environment.GetFolderPath(
                Environment.SpecialFolder.LocalApplicationData), "USDZ Viewer", "WebView2",
                Path.GetFileNameWithoutExtension(Application.ExecutablePath));
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsPinchZoomEnabled = false;
            core.Settings.IsSwipeNavigationEnabled = false;
            core.NavigationStarting += (_, e) => e.Cancel = e.Uri != Page;
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            core.AddWebResourceRequestedFilter(Origin + "*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += ServeResource;
            core.WebMessageReceived += HandleMessage;
            core.DocumentTitleChanged += (_, _) => Text = core.DocumentTitle;
            core.Navigate(Page);
            view.Focus();
        }
        catch (Exception ex)
        {
            if (IsDisposed) return;
            MessageBox.Show(this, "The viewer could not start. Check that Microsoft Edge WebView2 Runtime is installed.\n\n" +
                ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    // Only these embedded resources have URLs. The user's filesystem is never mapped.
    private void ServeResource(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var (name, type) = e.Request.Uri switch
        {
            Page => ("index.html", "text/html; charset=utf-8"),
            Origin + "bundle.js" => ("bundle.js", "text/javascript; charset=utf-8"),
            Origin + "viewer.css" => ("viewer.css", "text/css; charset=utf-8"),
            Origin + "sample.usdz" => ("Studio Camera.usdz", "model/vnd.usdz+zip"),
            Origin + "notices.txt" => ("THIRD-PARTY-NOTICES.txt", "text/plain; charset=utf-8"),
            _ => ("", "")
        };
        var content = name == "" ? null : Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        e.Response = content == null
            ? view.CoreWebView2.Environment.CreateWebResourceResponse(null, 404, "Not Found", "")
            : view.CoreWebView2.Environment.CreateWebResourceResponse(content, 200, "OK",
                $"Content-Type: {type}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
    }

    private void HandleMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (e.Source != Page) return;
        switch (e.TryGetWebMessageAsString())
        {
            case "ready":
                if (string.IsNullOrWhiteSpace(initialPath)) view.CoreWebView2.PostWebMessageAsString("empty");
                else _ = SendModelAsync(initialPath);
                break;
            case "open":
                // Let the WebView callback return before entering the modal dialog loop.
                BeginInvoke(ChooseFile);
                break;
            case "fullscreen":
                SetFullscreen(FormBorderStyle != FormBorderStyle.None);
                break;
        }
    }

    private void ChooseFile()
    {
        if (reading) return;
        using var dialog = new OpenFileDialog
        {
            Title = "Open USDZ file",
            Filter = "USDZ files (*.usdz)|*.usdz",
            DefaultExt = "usdz",
            RestoreDirectory = true
        };
        if (dialog.ShowDialog(this) == DialogResult.OK)
            _ = SendModelAsync(dialog.FileName);
    }

    private async Task SendModelAsync(string path)
    {
        if (reading || IsDisposed) return;
        reading = true;
        var core = view.CoreWebView2;
        void Error(string message) => core.PostWebMessageAsJson(JsonSerializer.Serialize(new { error = message }));
        try
        {
            if (!string.Equals(Path.GetExtension(path), ".usdz", StringComparison.OrdinalIgnoreCase))
            {
                Error("Choose a file with the .usdz extension.");
                return;
            }
            using var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read,
                128 * 1024, FileOptions.Asynchronous | FileOptions.SequentialScan);
            if (file.Length is 0 or > MaxBytes)
            {
                Error(file.Length == 0 ? "This file is empty." : "Choose a USDZ file smaller than 1 GB.");
                return;
            }
            var name = Path.GetFileName(path);
            core.PostWebMessageAsJson(JsonSerializer.Serialize(new { loading = name }));
            using var buffer = core.Environment.CreateSharedBuffer((ulong)file.Length);
            using (var output = buffer.OpenStream())
                await file.CopyToAsync(output);
            if (IsDisposed) return;
            core.PostSharedBufferToScript(buffer, CoreWebView2SharedBufferAccess.ReadOnly,
                JsonSerializer.Serialize(new { name }));
        }
        catch (Exception ex)
        {
            if (!IsDisposed) Error("Windows could not read the file. " + ex.Message);
        }
        finally
        {
            reading = false;
        }
    }

    private void SetFullscreen(bool enabled)
    {
        if (enabled)
        {
            var screen = Screen.FromControl(this);
            windowedState = WindowState;
            windowedBounds = windowedState == FormWindowState.Normal ? Bounds : RestoreBounds;
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            Bounds = screen.Bounds;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            Bounds = windowedBounds;
            WindowState = windowedState;
        }
        view.CoreWebView2.PostWebMessageAsString(enabled ? "fullscreen" : "windowed");
    }
}
