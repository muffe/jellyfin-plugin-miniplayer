using System.Security.Cryptography;
using System.Text;
using Newtonsoft.Json.Linq;

namespace Jellyfin.Plugin.Miniplayer;

public static class PlayerPatch
{
    // Jellyfin Web 12.4.0. The identifiers in these hooks are local to this build.
    public const string Filename = "playback-video.cef7bb9285428e16489d.chunk.js";
    public const string SettingsFilename = "38122.b252522a6faea2b99318.chunk.js";
    private const string SettingsDigest = "248417af0fd3324e388e10fe529f044ab36449629ff162c96be65d5254dbe31f";
    private const string Menu = "i.default.show({items:l,positionTo:e.positionTo})";
    private const string Select = "case\"stats\":return";
    private const string Options = "suboffset:a,onOption:xe";
    private const string Digest = "cca0d04a92b4d294dca54589199d1db138e3ad91a5cddade1e833a48d709b834";
    private const string Show = "e.addEventListener(\"viewshow\",(function(){try{P.A.on(y.f,\"playerchange\",ue)";
    private const string Stop = "e.removeEventListener(\"viewbeforehide\",Ue),Te(),y.f.stop(t)";
    private static readonly Lazy<string> Script = new(() =>
        Read("mini.js").Replace("/* MINI_CSS */", Read("mini.css"), StringComparison.Ordinal));

    public static string Transform(JObject request)
    {
        var source = request.Value<string>("contents") ?? string.Empty;
        var digest = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(source)));
        if (digest == SettingsDigest && Unique(source, Menu) && Unique(source, Select))
        {
            // The menu is shared with other players. Only our video view supplies this option.
            return source
                .Replace(Menu, "e.jfm&&l.push(e.jfm)," + Menu, StringComparison.Ordinal)
                .Replace(Select, "case\"jfmResume\":return t.jfm.toggle();" + Select, StringComparison.Ordinal);
        }

        if (digest != Digest || !Unique(source, Show) || !Unique(source, Stop) || !Unique(source, Options))
        {
            return source;
        }

        // Only a deliberate minimize action consumes the stop. Browser Back
        // and the close button still run Jellyfin's original stop handler.
        var chunk = source
            .Replace(Options, Options + ",jfm:jfMiniplayer.option(r)", StringComparison.Ordinal)
            .Replace(Show, "e.addEventListener(\"viewshow\",(async function(){try{const resume=jfMiniplayer.restore(y.f);if(resume)await resume;jfMiniplayer.attach(e,y.f,H.appRouter,P.A);P.A.on(y.f,\"playerchange\",ue)", StringComparison.Ordinal)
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
