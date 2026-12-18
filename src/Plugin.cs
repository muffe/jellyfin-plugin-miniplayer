using System.Runtime.Loader;
using System.Text.RegularExpressions;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Newtonsoft.Json.Linq;

namespace Jellyfin.Plugin.Miniplayer;

public sealed class Plugin : BasePlugin
{
    internal static readonly Guid PluginId = new("63b6e77c-a8b4-442c-9bc6-571570624e10");

    public Plugin()
    {
        var assembly = typeof(Plugin).Assembly;
        var path = assembly.Location;
        SetAttributes(path, Path.GetDirectoryName(path)!, assembly.GetName().Version!);
    }

    public override Guid Id => PluginId;
    public override string Name => "Miniplayer";
    public override string Description => "Keep watching while browsing Jellyfin Web in the same tab.";
}

public sealed class ServiceRegistrator : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection services, IServerApplicationHost host)
        => services.AddHostedService<Registration>();
}

// Register after Jellyfin has loaded the plugins. File Transformation exposes
// its callback API through reflection, so we don't ship a copy of its DLL.
internal sealed class Registration(ILogger<Registration> logger) : IHostedService
{
    public Task StartAsync(CancellationToken cancellationToken)
    {
        try
        {
            var register = AssemblyLoadContext.All.SelectMany(context => context.Assemblies)
                .FirstOrDefault(assembly => assembly.GetName().Name == "Jellyfin.Plugin.FileTransformation")
                ?.GetType("Jellyfin.Plugin.FileTransformation.PluginInterface")
                ?.GetMethod("RegisterTransformation");
            if (register is null)
            {
                logger.LogWarning("Miniplayer inactive. Install File Transformation and restart Jellyfin.");
                return Task.CompletedTask;
            }

            var callback = typeof(PlayerPatch);
            var payload = new JObject
            {
                ["id"] = Plugin.PluginId,
                ["fileNamePattern"] = $"^(?:{Regex.Escape(PlayerPatch.Filename)}|{Regex.Escape(PlayerPatch.SettingsFilename)})$",
                ["callbackAssembly"] = callback.Assembly.FullName,
                ["callbackClass"] = callback.FullName,
                ["callbackMethod"] = nameof(PlayerPatch.Transform)
            };
            register.Invoke(null, [payload]);
            logger.LogInformation("Registered Miniplayer for {Filename}", PlayerPatch.Filename);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Miniplayer registration failed. Keeping the original player.");
        }

        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
