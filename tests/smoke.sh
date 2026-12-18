#!/usr/bin/env bash
# Run against stock Jellyfin 12.4.0, with no network or access to a media library.
set -euo pipefail
cd "$(dirname "$0")/.."
node --test tests/resume.test.mjs
image=jellyfin/jellyfin@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771
player=playback-video.cef7bb9285428e16489d.chunk.js
settings=38122.b252522a6faea2b99318.chunk.js
tmp=$(mktemp -d)
container=
cleanup() {
    if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null; fi
    rm -rf "$tmp"
}
trap cleanup EXIT
mkdir -p "$tmp/plugins/Miniplayer_0.2.0.0"
cp src/bin/Release/net10.0/Jellyfin.Plugin.Miniplayer.dll "$tmp/plugins/Miniplayer_0.2.0.0/"
curl -fsSL https://github.com/IAmParadox27/jellyfin-plugin-file-transformation/releases/download/3.0.3.0/Release-12.4.0.zip -o "$tmp/ft.zip"
echo "c608b2ccf802a2cd5fa48632565488a3f0d3ac52cbb51a9ea0c1b8849f8819e9  $tmp/ft.zip" | sha256sum -c -
unzip -q "$tmp/ft.zip" -d "$tmp/plugins/FileTransformation_3.0.3.0"

container=$(docker run -d --network none --tmpfs /config:size=3g --tmpfs /cache:size=3g \
    -v "$tmp/plugins:/qa:ro" --entrypoint /bin/sh "$image" \
    -c 'cp -R /qa /config/plugins && exec /jellyfin/jellyfin')
fetch() {
    docker exec "$container" curl --max-time 10 -fsS "http://127.0.0.1:8096/web/$1"
}
for attempt in {1..60}; do
    if fetch "$player" >"$tmp/player.js" 2>/dev/null; then break; fi
    sleep 1
done
docker logs "$container" > "$tmp/log" 2>&1
grep -F 'Loaded plugin: Miniplayer 0.2.0.0' "$tmp/log"
grep -F 'jfMiniplayer.attach(' "$tmp/player.js" >/dev/null
grep -F 'jfMiniplayer.leave(' "$tmp/player.js" >/dev/null
grep -F 'jfMiniplayer.restore(' "$tmp/player.js" >/dev/null
grep -F 'jfMiniplayer.option(' "$tmp/player.js" >/dev/null
node --check "$tmp/player.js"
fetch "$settings" >"$tmp/settings.js"
grep -F 'case"jfmResume"' "$tmp/settings.js" >/dev/null
node --check "$tmp/settings.js"
fetch main.jellyfin.bundle.js | cmp - <(docker exec "$container" cat /jellyfin/jellyfin-web/main.jellyfin.bundle.js)

# Simulate a different web build under the same filename in this disposable container.
docker exec -u 0 "$container" sh -c 'echo "/* unknown */" >> "$1"' sh "/jellyfin/jellyfin-web/$player"
fetch "$player" | cmp - <(docker exec "$container" cat "/jellyfin/jellyfin-web/$player")
echo 'Player hooks and fallback verified.'
