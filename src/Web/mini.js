// Runs in the video chunk's closure. Jellyfin owns the video and the session.
const jfMiniplayer = (() => {
    let pending = null;
    let closeOverlay = null;
    let corner = 'br';
    const paths = {
        shrink: '<path d="m5 9 7 7 7-7" stroke-width="2.4"/>',
        expand: '<path d="M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6"/>',
        close: '<path d="m6 6 12 12M6 18 18 6"/>',
        play: '<path d="M6 4v16l13-8z" fill="currentColor"/>',
        pause: '<path d="M8 5v14m8-14v14" stroke-width="4"/>',
        sound: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14"/>',
        muted: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m-6 0 6-6"/>',
        back: '<path d="M4 9a9 9 0 1 1 0 7M4 4v5h5"/><text x="12.4" y="15.6">10</text>',
        ahead: '<path d="M20 9a9 9 0 1 0 0 7m0-12v5h-5"/><text x="11.6" y="15.6">10</text>',
    };

    function icon(button, key, label) {
        if (button.dataset.symbol === key) return;
        button.dataset.symbol = key;
        button.title = label;
        button.setAttribute('aria-label', label);
        button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[key]}</svg>`;
    }

    const style = document.createElement('style');
    style.textContent = `/* MINI_CSS */`;
    document.head.append(style);

    function headerButton(key, label) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'jfm-command jfm-' + key;
        icon(button, key, label);
        return button;
    }

    const snapshotKey = 'jfm.resume';
    function preferenceKey() {
        const api = window.ApiClient;
        const user = api?.getCurrentUserId();
        return user && snapshotKey + '.' + api.serverId() + '.' + user;
    }

    function option(player) {
        try {
            const key = preferenceKey();
            if (!key || !player?.isLocalPlayer) return;
            const enabled = localStorage.getItem(key) !== 'off';
            return {
                id: 'jfmResume', name: 'Resume on reload', asideText: enabled ? 'On' : 'Off',
                toggle() {
                    try {
                        if (enabled) localStorage.setItem(key, 'off');
                        else localStorage.removeItem(key);
                    } catch (error) {
                        console.warn('Could not save resume preference', error);
                    }
                },
            };
        } catch {
            // Storage can be unavailable in private browsing.
        }
    }

    // Jellyfin stops playback during beforeunload. Keep its final report in
    // memory until the document actually goes away, including on a reload.
    function watchReload(page, manager, events) {
        const key = preferenceKey();
        if (!key) return;
        let snapshot;
        function stopped(_, {player, state}) {
            snapshot = null;
            const {NowPlayingItem: item, PlayState: play} = state;
            if (!player.isLocalPlayer || !['Episode', 'Movie', 'Video'].includes(item?.Type)
                || item.ServerId !== window.ApiClient?.serverId()) return;
            if (play.PositionTicks >= 0 && play.PositionTicks < item.RunTimeTicks) {
                snapshot = {key, id: item.Id, ticks: play.PositionTicks, paused: play.IsPaused};
            }
        }
        function save() {
            try {
                if (snapshot && key === preferenceKey() && localStorage.getItem(key) !== 'off') {
                    sessionStorage.setItem(snapshotKey, JSON.stringify(snapshot));
                }
            } catch {
                // Storage can be unavailable in private browsing.
            }
        }
        const started = () => { snapshot = null; };
        events.on(manager, 'playbackstart', started);
        events.on(manager, 'playbackstop', stopped);
        window.addEventListener('pagehide', save);
        page.addEventListener('viewbeforehide', () => {
            events.off(manager, 'playbackstart', started);
            events.off(manager, 'playbackstop', stopped);
            window.removeEventListener('pagehide', save);
        }, {once: true});
    }

    function restore(manager) {
        try {
            const raw = sessionStorage.getItem(snapshotKey);
            if (!raw) return;
            sessionStorage.removeItem(snapshotKey);
            const {key, id, ticks, paused} = JSON.parse(raw);
            if (performance.getEntriesByType('navigation')[0]?.type !== 'reload'
                || key !== preferenceKey() || localStorage.getItem(key) === 'off'
                || !/^[a-f0-9]{32}$/i.test(id) || !Number.isSafeInteger(ticks) || ticks < 0
                || manager.getCurrentPlayer()) return;
            return manager.play({
                ids: [id], serverId: window.ApiClient.serverId(), startPositionTicks: ticks, enableRemotePlayers: false,
            }).then(() => {
                const player = manager.getCurrentPlayer();
                if (paused && player) manager.pause(player);
                // When autoplay is blocked, Jellyfin never receives "playing"
                // and leaves the video above the controls.
                document.querySelector('.videoPlayerContainer-onTop')?.classList.remove('videoPlayerContainer-onTop');
            });
        } catch {
            // Continue with the normal video view when there is no usable snapshot.
        }
    }

    function attach(page, manager, router, events) {
        closeOverlay?.();
        if (manager.getCurrentPlayer()?.isLocalPlayer) watchReload(page, manager, events);
        const header = document.querySelector('.videoOsd-appBar');
        const back = header?.querySelector(':scope > button:first-child');
        if (!back?.querySelector('[data-testid="ArrowBackIcon"]') || header.querySelector('.jfm-shrink') || !manager.getCurrentPlayer()?.isLocalPlayer) return;
        const minimize = headerButton('shrink', 'Minimize and browse');
        const close = headerButton('close', 'Stop playback');
        minimize.onclick = event => {
            event.stopPropagation();
            if (pending || !manager.getCurrentPlayer()?.isLocalPlayer) return;
            if (document.fullscreenElement) document.exitFullscreen().catch(console.warn);
            pending = page;
            setTimeout(() => { if (pending === page) pending = null; }, 2500);
            router.back();
        };
        close.onclick = event => {
            event.stopPropagation();
            back.click();
        };
        back.before(minimize);
        header.append(close);
        page.addEventListener('viewbeforehide', () => {
            minimize.remove();
            close.remove();
        }, {once: true});
    }

    function leave(page, manager, router) {
        if (pending !== page) return false;
        pending = null;
        const player = manager.getCurrentPlayer();
        const video = document.querySelector('.videoPlayerContainer video.htmlvideoplayer');
        if (!video || video.ended || !player?.isLocalPlayer) return false;
        try {
            mount(video, manager, player, router);
            return true;
        } catch (error) {
            closeOverlay?.();
            console.warn('Miniplayer unavailable', error);
            return false;
        }
    }

    function clock(seconds) {
        const s = Math.floor(seconds || 0);
        const pad = n => String(n).padStart(2, '0');
        const minutes = Math.floor(s / 60) % 60;
        return (s >= 3600 ? Math.floor(s / 3600) + ':' + pad(minutes) : minutes) + ':' + pad(s % 60);
    }

    function mount(video, manager, player, router) {
        const host = video.closest('.videoPlayerContainer');
        const item = manager.currentItem(player);
        const ui = document.createElement('section');
        ui.className = 'vm-panel';
        ui.setAttribute('aria-label', 'Miniplayer');
        ui.innerHTML = `
            <div class="vm-top"><strong></strong><button data-btn="expand"></button><button data-btn="close"></button></div>
            <div class="vm-controls"><button data-btn="back"></button><button data-btn="toggle"></button><button data-btn="ahead"></button></div>
            <div class="vm-bottom"><button data-btn="volume"></button><span></span></div>
            <input type="range" min="0" step="1" value="0" aria-label="Seek">`;
        const button = id => ui.querySelector('[data-btn="' + id + '"]');
        const toggle = button('toggle');
        const volume = button('volume');
        const slider = ui.querySelector('input');
        const stamp = ui.querySelector('.vm-bottom span');
        ui.querySelector('strong').textContent = item.SeriesName
            ? `${item.SeriesName}  S${item.ParentIndexNumber} E${item.IndexNumber}` : item.Name;
        icon(button('expand'), 'expand', 'Return to player');
        icon(button('close'), 'close', 'Stop playback');
        icon(button('back'), 'back', 'Back 10 seconds');
        icon(button('ahead'), 'ahead', 'Forward 10 seconds');

        const events = new AbortController();
        const listen = (element, type, fn) => element.addEventListener(type, fn, {signal: events.signal});
        const observer = new MutationObserver(() => {
            if (!video.isConnected || !host.contains(video)) dispose();
        });
        let preview = false;
        let idle;
        const locked = document.body.classList.contains('hide-scroll');
        function dispose() {
            clearTimeout(idle);
            observer.disconnect();
            events.abort();
            ui.remove();
            host.classList.remove('jfm-mini');
            host.style.removeProperty('translate');
            delete host.dataset.corner;
            closeOverlay = null;
        }
        closeOverlay = dispose;
        const expand = () => {
            if (locked) document.body.classList.add('hide-scroll');
            router.showVideoOsd();
        };
        const stop = () => {
            dispose();
            manager.stop(player);
        };
        function reveal() {
            ui.classList.add('vm-visible');
            clearTimeout(idle);
            idle = setTimeout(() => ui.classList.remove('vm-visible'), 2300);
        }
        function progress() {
            const total = manager.duration(player) / 1e7;
            if (!(total > 0) || !Number.isFinite(total)) {
                slider.hidden = true;
                return;
            }
            slider.hidden = false;
            slider.max = Math.floor(total);
            if (!preview) slider.value = Math.floor(manager.currentTime(player) / 1000);
            stamp.textContent = clock(slider.value) + ' / ' + clock(total);
            slider.style.setProperty('--played', (100 * slider.value / total) + '%');
        }
        function sync() {
            icon(toggle, video.paused ? 'play' : 'pause', video.paused ? 'Play' : 'Pause');
            icon(volume, video.muted ? 'muted' : 'sound', video.muted ? 'Unmute' : 'Mute');
            ui.classList.toggle('vm-paused', video.paused);
        }
        function seek(delta) {
            const end = manager.duration(player) - 1e7;
            if (end > 0) manager.seek(Math.max(0, Math.min(end, manager.getCurrentTicks(player) + delta * 1e7)), player);
        }
        button('expand').onclick = expand;
        button('close').onclick = stop;
        toggle.onclick = () => manager.playPause(player);
        volume.onclick = () => manager.toggleMute(player);
        button('back').onclick = () => seek(-10);
        button('ahead').onclick = () => seek(10);
        slider.oninput = () => { preview = true; progress(); };
        slider.onchange = () => { preview = false; manager.seek(Number(slider.value) * 1e7, player); };
        slider.onpointercancel = () => { preview = false; };
        ui.onkeydown = event => {
            event.stopPropagation();
            if (event.key === 'Escape') expand();
        };
        ui.onclick = event => event.stopPropagation();
        ui.ondblclick = event => { if (!event.target.closest('button,input')) expand(); };
        ui.onpointermove = reveal;
        ui.onpointerleave = () => ui.classList.remove('vm-visible');
        ui.onpointerdown = event => {
            reveal();
            if (event.button !== 0 || event.target.closest('button,input')) return;
            ui.setPointerCapture(event.pointerId);
            const {clientX: x, clientY: y} = event;
            ui.onpointermove = move => {
                host.style.translate = (move.clientX - x) + 'px ' + (move.clientY - y) + 'px';
            };
            ui.onlostpointercapture = end => {
                if (Math.hypot(end.clientX - x, end.clientY - y) > 10) {
                    corner = (end.clientY < innerHeight / 2 ? 't' : 'b') + (end.clientX < innerWidth / 2 ? 'l' : 'r');
                    host.dataset.corner = corner;
                }
                host.style.removeProperty('translate');
                ui.onpointermove = reveal;
            };
        };
        listen(video, 'timeupdate', progress);
        for (const name of ['pause', 'play', 'volumechange']) listen(video, name, sync);
        listen(video, 'ended', dispose);
        listen(video, 'emptied', dispose);
        listen(window, 'hashchange', () => {
            if (/^#\/(login|selectserver|startup)/i.test(location.hash)) stop();
        });
        observer.observe(document.body, { childList: true });
        observer.observe(host, { childList: true });
        sync();
        progress();
        host.dataset.corner = corner;
        host.classList.add('jfm-mini');
        host.append(ui);
        document.body.classList.remove('hide-scroll');
        reveal();
    }
    return {attach, leave, option, restore};
})();
