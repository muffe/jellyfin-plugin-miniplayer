using System.Security.Cryptography;
using System.Text;
using Newtonsoft.Json.Linq;

namespace Jellyfin.Plugin.Miniplayer;

public static class PlayerPatch
{
    // Jellyfin Web 12.4.0. The identifiers in these hooks are local to this build.
    public const string Filename = "playback-video.cef7bb9285428e16489d.chunk.js";
    private const string Digest = "cca0d04a92b4d294dca54589199d1db138e3ad91a5cddade1e833a48d709b834";
    private const string Show = "e.addEventListener(\"viewshow\",(function(){try{P.A.on(y.f,\"playerchange\",ue)";
    private const string Stop = "e.removeEventListener(\"viewbeforehide\",Ue),Te(),y.f.stop(t)";
    private static readonly Lazy<string> Script = new(() =>
        Read("mini.js").Replace("/* MINI_CSS */", Read("mini.css"), StringComparison.Ordinal));

    public static string Transform(JObject request)
    {
        var source = request.Value<string>("contents") ?? string.Empty;
        if (Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(source))) != Digest
            || !Unique(source, Show) || !Unique(source, Stop))
        {
            return source;
        }

        // Only a deliberate minimize action consumes the stop. Browser Back
        // and the close button still run Jellyfin's original stop handler.
        var chunk = source
            .Replace(Show, "e.addEventListener(\"viewshow\",(function(){jfMiniplayer.attach(e,y.f,H.appRouter)}))," + Show, StringComparison.Ordinal)
            .Replace(Stop, "e.removeEventListener(\"viewbeforehide\",Ue),Te(),jfMiniplayer.leave(e,y.f,H.appRouter)?(0,B.FB)(B.KH.None):y.f.stop(t)", StringComparison.Ordinal);
        return "(() => {\n" + Script.Value + "\n" + chunk + "\n})();\n";
    }

    private static bool Unique(string source, string hook)
    {
        int start = source.IndexOf(hook, StringComparison.Ordinal);
        return start >= 0 && start == source.LastIndexOf(hook, StringComparison.Ordinal);
    }

    private static string Read(string name)
    {
        using var stream = typeof(PlayerPatch).Assembly.GetManifestResourceStream("Jellyfin.Plugin.Miniplayer.Web." + name)
            ?? throw new InvalidOperationException("Missing resource " + name);
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }
}
