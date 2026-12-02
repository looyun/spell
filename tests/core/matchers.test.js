import test from 'node:test';
import assert from 'node:assert/strict';
import { GlobalMatchers } from '../../src/core/matchers.js';

class MockWorker {
    static instances = [];

    constructor(url, options) {
        this.url = url;
        this.options = options;
        this.messages = [];
        this.terminated = false;
        MockWorker.instances.push(this);
    }

    postMessage(message) {
        this.messages.push(message);
    }

    emit(data) {
        this.onmessage?.({ data });
    }

    terminate() {
        this.terminated = true;
    }
}

function setup(t, options = {}) {
    const originalWorker = globalThis.Worker;
    globalThis.Worker = MockWorker;
    MockWorker.instances = [];
    const matchers = new GlobalMatchers({
        initializationTimeout: 1000,
        requestTimeout: 1000,
        maxPendingRequests: 2,
        ...options
    });
    t.after(() => {
        matchers._teardown();
        globalThis.Worker = originalWorker;
    });
    return matchers;
}

const flushRequests = () => new Promise(resolve => setImmediate(resolve));
const artist = [{ word: 'artist', start: 0, end: 6 }];
const character = [{ word: 'hero', start: 7, end: 11 }];

test('initialization waits for ready without polling and can retry after failure', async t => {
    const matchers = setup(t);
    const firstInit = matchers.initialize();
    const firstWorker = MockWorker.instances[0];
    assert.equal(firstWorker.messages[0].type, 'init');
    assert.equal(matchers.isInitialized, false);
    firstWorker.emit({ type: 'error', error: 'tag download failed' });
    await assert.rejects(firstInit, /tag download failed/);
    assert.equal(firstWorker.terminated, true);
    assert.equal(matchers.initPromise, null);

    const secondInit = matchers.initialize();
    const secondWorker = MockWorker.instances[1];
    secondWorker.emit({ type: 'ready' });
    await secondInit;
    assert.equal(matchers.isInitialized, true);
    assert.equal(matchers.initPromise, null);
});

test('initialization timeout rejects and permits recovery', async t => {
    const matchers = setup(t, { initializationTimeout: 10 });
    await assert.rejects(matchers.initialize(), /initialization timeout/);
    assert.equal(matchers.worker, null);

    const retry = matchers.initialize();
    MockWorker.instances[1].emit({ type: 'ready' });
    await retry;
    assert.equal(matchers.isInitialized, true);
});

test('worker errors reject pending matches instead of silently waiting', async t => {
    const matchers = setup(t);
    const init = matchers.initialize();
    MockWorker.instances[0].emit({ type: 'ready' });
    await init;
    const request = matchers._sendMatchRequest('cat');
    await flushRequests();
    MockWorker.instances[0].onerror({ message: 'crashed' });
    await assert.rejects(request, /crashed/);
    assert.equal(matchers.pendingRequests.size, 0);
});

test('artist and character calls share one scan for identical text', async t => {
    const matchers = setup(t);
    const init = matchers.initialize();
    const worker = MockWorker.instances[0];
    worker.emit({ type: 'ready' });
    await init;

    const artistPromise = matchers.findArtistMatches('artist hero');
    const characterPromise = matchers.findCharacterMatches('artist hero');
    await flushRequests();
    assert.equal(worker.messages.filter(message => message.type === 'match').length, 1);
    const { id } = worker.messages.find(message => message.type === 'match');
    worker.emit({ type: 'result', id, matches: { artist, character } });
    assert.deepEqual(await artistPromise, artist);
    assert.deepEqual(await characterPromise, character);
    assert.equal(matchers.pendingRequests.size, 0);
});

test('cancelling one merged caller does not cancel the remaining caller', async t => {
    const matchers = setup(t);
    const init = matchers.initialize();
    const worker = MockWorker.instances[0];
    worker.emit({ type: 'ready' });
    await init;

    const controller = new AbortController();
    const cancelled = matchers.findArtistMatches('cat', { signal: controller.signal });
    const remaining = matchers.findCharacterMatches('cat');
    await flushRequests();
    controller.abort();
    assert.deepEqual(await cancelled, []);
    assert.equal(worker.messages.some(message => message.type === 'cancel'), false);
    assert.equal(matchers.pendingRequests.size, 1);
    const { id } = worker.messages.find(message => message.type === 'match');
    worker.emit({ type: 'result', id, matches: { artist, character } });
    assert.deepEqual(await remaining, character);
});

test('cancelling the last caller releases the queue slot and notifies the worker', async t => {
    const matchers = setup(t);
    const init = matchers.initialize();
    const worker = MockWorker.instances[0];
    worker.emit({ type: 'ready' });
    await init;

    const controller = new AbortController();
    const request = matchers._sendMatchRequest('cat', { signal: controller.signal });
    await flushRequests();
    controller.abort();
    await assert.rejects(request, /cancelled|aborted/i);
    assert.equal(matchers.pendingRequests.size, 0);
    assert.equal(matchers.requestsByText.size, 0);
    assert.deepEqual(worker.messages.find(message => message.type === 'cancel'),
        { type: 'cancel', id: 1 });
});

test('queue limit rejects excess unique texts and frees slots after completion', async t => {
    const matchers = setup(t);
    const init = matchers.initialize();
    const worker = MockWorker.instances[0];
    worker.emit({ type: 'ready' });
    await init;

    const first = matchers._sendMatchRequest('one');
    const second = matchers._sendMatchRequest('two');
    await flushRequests();
    await assert.rejects(matchers._sendMatchRequest('three'), /queue is full/);
    const requests = worker.messages.filter(message => message.type === 'match');
    worker.emit({ type: 'result', id: requests[0].id, matches: { artist: [], character: [] } });
    await first;
    const third = matchers._sendMatchRequest('three');
    await flushRequests();
    worker.emit({ type: 'result', id: requests[1].id, matches: { artist: [], character: [] } });
    const thirdRequest = worker.messages.filter(message => message.type === 'match')[2];
    worker.emit({ type: 'result', id: thirdRequest.id, matches: { artist, character } });
    await second;
    assert.deepEqual(await third, { artist, character });
});

test('request timeout rejects, cleans timers and sends cancellation', async t => {
    const matchers = setup(t, { requestTimeout: 10 });
    const init = matchers.initialize();
    const worker = MockWorker.instances[0];
    worker.emit({ type: 'ready' });
    await init;

    await assert.rejects(matchers._sendMatchRequest('cat'), /timeout/);
    assert.equal(matchers.pendingRequests.size, 0);
    assert.equal(matchers.requestsByText.size, 0);
    assert.ok(worker.messages.some(message => message.type === 'cancel'));
});

test('throwOnError rejects while the default API keeps returning empty matches', async t => {
    const matchers = setup(t, { requestTimeout: 10 });
    const init = matchers.initialize();
    MockWorker.instances[0].emit({ type: 'ready' });
    await init;

    await assert.rejects(matchers.findMatches('cat', { throwOnError: true }), /timeout/);
    assert.deepEqual(await matchers.findMatches('cat'), { artist: [], character: [] });
});

test('late results and already-aborted signals do not create requests', async t => {
    const matchers = setup(t);
    const init = matchers.initialize();
    const worker = MockWorker.instances[0];
    worker.emit({ type: 'ready' });
    await init;

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(matchers._sendMatchRequest('cat', { signal: controller.signal }), /cancelled|aborted/i);
    assert.equal(worker.messages.length, 1);
    assert.equal(matchers.pendingRequests.size, 0);
});
