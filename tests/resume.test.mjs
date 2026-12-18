import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/Web/mini.js', import.meta.url), 'utf8');
const item = { Id: 'a'.repeat(32), Type: 'Episode', ServerId: 'server', RunTimeTicks: 1e10 };

function setup() {
    const data = new Map();
    const storage = {
        setItem: (key, value) => data.set(key, value),
        getItem: key => data.get(key),
        removeItem: key => data.delete(key),
    };
    const window = new EventTarget();
    window.ApiClient = { serverId: () => 'server', getCurrentUserId: () => 'user' };
    const nav = { type: 'reload' };
    const plugin = runInNewContext(source + '\njfMiniplayer', {
        window, localStorage: storage, sessionStorage: storage,
        document: { createElement: () => ({}), head: { append() {} }, querySelector: () => null },
        performance: { getEntriesByType: () => [nav] },
    });
    const page = new EventTarget();
    const player = { isLocalPlayer: true };
    const manager = new EventEmitter();
    manager.getCurrentPlayer = () => player;
    const events = {
        on: (target, name, fn) => target.on(name, fn),
        off: (target, name, fn) => target.off(name, fn),
    };
    plugin.attach(page, manager, {}, events);
    function stop(position = 123456789) {
        const state = { NowPlayingItem: item, PlayState: { PositionTicks: position, IsPaused: true } };
        manager.emit('playbackstop', {}, { player, state });
    }
    const hide = () => window.dispatchEvent(new Event('pagehide'));
    return { data, plugin, window, nav, player, page, manager, stop, hide };
}

test('only pagehide writes the final report, and reload consumes it once', async () => {
    const { data, plugin, manager, player, stop, hide } = setup();
    assert.equal(plugin.option(player).asideText, 'On');
    stop();
    assert.equal(data.size, 0);
    hide();
    assert.equal(data.size, 1);
    let current, paused;
    const fresh = {
        getCurrentPlayer: () => current,
        async play(options) {
            assert.equal(options.ids[0], item.Id);
            assert.equal(options.startPositionTicks, 123456789);
            assert.equal(options.enableRemotePlayers, false);
            current = player;
        },
        pause: target => { paused = target; },
    };
    await plugin.restore(fresh);
    assert.equal(paused, player);
    assert.equal(data.size, 0);
    assert.equal(manager.listenerCount('playbackstop'), 1);
});

test('leaving the player detaches the listener and discards a pending stop', () => {
    const { data, manager, page, stop, hide } = setup();
    stop();
    page.dispatchEvent(new Event('viewbeforehide'));
    hide();
    assert.equal(manager.listenerCount('playbackstop'), 0);
    assert.equal(data.size, 0);
});

test('preference is per user and disabled playback leaves no snapshot', () => {
    const { data, plugin, player, window, stop, hide } = setup();
    plugin.option(player).toggle();
    stop();
    hide();
    assert.equal(data.has('jfm.resume'), false);
    assert.equal(plugin.option(player).asideText, 'Off');
    window.ApiClient.getCurrentUserId = () => 'someone-else';
    assert.equal(plugin.option(player).asideText, 'On');
});

test('ordinary navigation and account changes cannot restart a video', () => {
    for (const reason of ['navigation', 'account']) {
        const { data, plugin, window, nav, stop, hide } = setup();
        stop();
        hide();
        if (reason === 'navigation') nav.type = 'navigate';
        else window.ApiClient.getCurrentUserId = () => 'someone-else';
        let played = false;
        plugin.restore({ getCurrentPlayer: () => null, play() { played = true; } });
        assert.equal(played, false);
        assert.equal(data.size, 0);
    }
});
