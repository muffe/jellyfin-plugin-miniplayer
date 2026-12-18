# Jellyfin Miniplayer

I wanted to look for the next episode without stopping the one I was watching.

![Afterlight playing in the bottom right corner of the Jellyfin movie library with the playback controls visible](docs/screenshots/browsing.png)

Click the **down arrow** in the top left of the player. The video keeps playing in the same tab while you browse. Drag it to any corner, jump 10 seconds either way or double-click the video to bring it back. **×** stops playback. The browser's Back button still works as usual.

| Minimize from the player | Drag to another corner |
| --- | --- |
| [![The highlighted down arrow in the top left of the player](docs/screenshots/minimize.png)](docs/screenshots/minimize.png) | [![Miniplayer docked in the top left with the controls hidden](docs/screenshots/docked.png)](docs/screenshots/docked.png) |

## Resume on reload

Reload the full player tab to reopen the same episode or movie at the last position. Paused videos stay paused. If your browser blocks autoplay, press Play to continue. To turn this off for your account in this browser, open the player’s gear menu and click **Resume on reload**.

The plugin saves the final playback position once in the tab’s session storage when the page closes. It leaves the URL and browser history alone. Closing the player or minimizing it ends this behavior until you open the full player again.

## Install

Tested with **Jellyfin Server and Web 12.4.0** and **File Transformation 3.0.3.0**. This is an early release for the web client served by Jellyfin. Standalone web clients and native players are outside its scope.

1. Open **Dashboard → Plugins → Repositories**. If you already have [File Transformation](https://github.com/IAmParadox27/jellyfin-plugin-file-transformation), skip to step 3.
2. Add the File Transformation repository, install **File Transformation** from the catalog and restart Jellyfin.

   ```text
   https://www.iamparadox.dev/jellyfin/plugins/manifest.json
   ```

3. Add a repository called **Miniplayer** with this URL.

   ```text
   https://raw.githubusercontent.com/muffe/jellyfin-plugin-miniplayer/main/manifest.json
   ```

4. Install **Miniplayer** from the catalog, restart Jellyfin and hard refresh the browser tab. Start a video and move the mouse to show the controls.

For a manual install, extract the [release ZIP](https://github.com/muffe/jellyfin-plugin-miniplayer/releases/latest) into a new Miniplayer folder in your Jellyfin plugins directory. File Transformation is still required.

## How it works

The plugin uses File Transformation to modify the player and its settings menu. It keeps Jellyfin's existing video element and playback session. It doesn't write to the web client directory or need a reverse proxy.

The player hooks depend on the exact Jellyfin Web build. Both the filename and SHA-256 must match. If the arrow disappears after an update, check the installed Web version and the server log for `Registered Miniplayer`. Unknown builds keep the stock player.

To remove it, uninstall **Miniplayer**, restart Jellyfin and hard refresh the tab. Leave File Transformation installed if other plugins use it.

## Development

Build with the .NET 10 SDK. The smoke test uses Docker, Bash, Node.js, curl, unzip and sha256sum on Linux.

```sh
dotnet build src -c Release
tests/smoke.sh
```

The test checks reload behavior, starts an isolated Jellyfin server, checks the player and menu hooks and verifies the fallback with a modified file. When adding a web build, also test minimizing from fullscreen, navigation, seeking, returning to the player and stopping playback.

[GPL-3.0](LICENSE) · Independent community plugin for [Jellyfin Web](https://github.com/jellyfin/jellyfin-web).
