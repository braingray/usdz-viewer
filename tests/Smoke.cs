using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using UsdzViewer;

static class Smoke
{
    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        using var form = new ViewerWindow(args.FirstOrDefault());
        form.StartPosition = FormStartPosition.Manual;
        form.Location = new Point(-21000, -21000);
        form.ShowInTaskbar = false;
        form.ClientSize = new Size(1200, 780);
        int result = 1;
        form.Shown += async (_, _) =>
        {
            try
            {
                var view = form.Controls.OfType<WebView2>().Single();
                for (int i = 0; i < 250 && view.CoreWebView2 == null; i++) await Task.Delay(100);
                var core = view.CoreWebView2 ?? throw new Exception("WebView2 did not start.");
                if (args.Length == 0)
                {
                    await WaitUntil(core, "document.querySelector('#empty')?.hidden === false");
                    await Assert(core, "document.getElementById('controls').hidden && document.getElementById('filename').textContent === ''");
                    await Assert(core, "document.getElementById('browse').checkVisibility() && document.title === 'USDZ Viewer'");
                    await Assert(core, "!performance.getEntriesByType('resource').some(r => r.name.endsWith('.usdz'))");
                    await Capture(core, "empty");
                    Console.WriteLine("Empty launch passed. Opening the sample explicitly.");
                    await core.ExecuteScriptAsync("document.querySelector('#help').click(); document.querySelector('.sample-button').click()");
                }
                await WaitUntil(core, "document.querySelector('#controls')?.hidden === false || document.querySelector('#problem')?.hidden === false");
                Console.WriteLine(await core.ExecuteScriptAsync("document.body?.innerText"));
                await Capture(core, "viewer");
                await Assert(core, "!document.getElementById('controls').hidden");
                await Assert(core, "document.getElementById('problem').hidden");
                await Assert(core, "document.querySelector('#viewport').width > 0");
                var expected = args.Length == 0 ? "Studio Camera.usdz" : Path.GetFileName(args[0]);
                await Assert(core, "document.getElementById('filename').textContent === " +
                    System.Text.Json.JsonSerializer.Serialize(expected));
                await Assert(core, "document.getElementById('empty').hidden && document.title.startsWith(document.getElementById('filename').textContent)");
                if (args.Length > 0)
                    await Assert(core, "!performance.getEntriesByType('resource').some(r => r.name.endsWith('/sample.usdz'))");
                await core.ExecuteScriptAsync("document.querySelector('#mode').click(); document.querySelector('[data-mode=clay]').click()");
                await Assert(core, "document.querySelector('#mode-name').textContent === 'Clay'");
                await core.ExecuteScriptAsync("document.querySelector('#grid').click(); document.querySelector('button.axis-Z:not(.negative)').click()");
                await Assert(core, "document.querySelector('#grid').ariaPressed === 'false'");
                await Task.Delay(250);
                await Capture(core, "clay");
                form.ClientSize = new Size(600, 460);
                await core.ExecuteScriptAsync("document.querySelector('#fit').click(); document.querySelector('#mode').click()");
                await Task.Delay(400);
                await Capture(core, "small");
                await core.ExecuteScriptAsync("document.querySelector('[data-mode=wireframe]').click(); document.querySelector('#spin').click()");
                await Assert(core, "document.querySelector('#spin').ariaPressed === 'true'");
                await core.ExecuteScriptAsync("document.querySelector('#fit').click()");
                await Assert(core, "document.querySelector('#spin').ariaPressed === 'false'");
                await core.ExecuteScriptAsync("document.querySelector('#help').click(); document.querySelector('#licenses').click()");
                await WaitUntil(core, "document.querySelector('#notices').open && document.querySelector('#notices pre').textContent.includes('Three.js')");
                await core.ExecuteScriptAsync("document.querySelector('#close-notices').click(); document.querySelector('#done').click()");
                var bytes = File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Pyramid.usdz"));
                var data = Convert.ToBase64String(bytes);
                await core.ExecuteScriptAsync($$"""
                    function simulateDrop(content, name) {
                        const transfer = new DataTransfer();
                        transfer.items.add(new File([content], name));
                        window.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer }));
                    }
                    simulateDrop(Uint8Array.from(atob('{{data}}'), c => c.charCodeAt(0)), 'Dropped model.USDZ');
                    """);
                await WaitUntil(core, "document.getElementById('filename').textContent === 'Dropped model.USDZ'");
                await Assert(core, "document.getElementById('metadata').textContent.includes('6 triangles')");
                await core.ExecuteScriptAsync("""
                    simulateDrop('bad', 'incomplete.usdz');
                    """);
                await WaitUntil(core, "!document.getElementById('problem').hidden");
                await Assert(core, "!document.getElementById('controls').hidden && document.getElementById('filename').textContent === 'Dropped model.USDZ'");
                Console.WriteLine("Passed.");
                result = 0;
            }
            catch (Exception e) { Console.Error.WriteLine(e); }
            finally { form.Close(); }
        };
        Application.Run(form);
        return result;
    }

    static async Task WaitUntil(CoreWebView2 core, string expression)
    {
        for (int attempt = 0; attempt < 120; attempt++)
        {
            if (await core.ExecuteScriptAsync(expression) == "true") return;
            await Task.Delay(100);
        }
        throw new TimeoutException("Timed out waiting for " + expression);
    }

    static async Task Assert(CoreWebView2 core, string expression)
    {
        if (await core.ExecuteScriptAsync(expression) != "true")
            throw new Exception("Assertion failed: " + expression);
    }

    static async Task Capture(CoreWebView2 core, string name)
    {
        var folder = Environment.GetEnvironmentVariable("VIEWER_CAPTURES");
        if (folder is null) return;
        await Task.Delay(350);
        using var stream = File.Create(Path.Combine(folder, name + ".png"));
        await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
    }
}
