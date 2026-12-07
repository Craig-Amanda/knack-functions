const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE_PATH = process.env.KNACK_FUNCTIONS_SOURCE || path.join(__dirname, '../knackFunctions.js');
const source = fs.readFileSync(SOURCE_PATH, 'utf8');
const classSource = source.slice(source.indexOf('class KnackAPI {'), source.indexOf('/**\n * Returns a shared KnackAPI client'));

/**
 * Loads the KnackAPI class into a fresh context with a fetch that records when each request starts.
 * @param {(call: {url: string, method: string, index: number}) => {status: number, headers?: Object}} respond
 * @param {number} [latencyMs=40]
 * @param {Object} [globalsOverride={}] - Replaces context globals, e.g. a throttled setTimeout.
 */
function loadKnackApi(respond, latencyMs = 40, globalsOverride = {}) {
    const starts = [];

    const fetch = async (url, options = {}) => {
        const call = { url, method: options.method || 'GET', index: starts.length, at: performance.now() };
        starts.push(call);
        const { status, headers = {} } = respond(call);
        await new Promise((resolve) => setTimeout(resolve, latencyMs));
        const headerMap = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]));
        return {
            ok: status >= 200 && status < 300,
            status,
            statusText: String(status),
            headers: { get: (name) => headerMap.get(String(name).toLowerCase()) || null, forEach: (fn) => headerMap.forEach(fn) },
            text: async () => (status === 200 ? '{"id":"rec"}' : '{"errors":["Too many requests"]}'),
        };
    };

    const context = vm.createContext({
        console: { log() {}, warn() {}, error() {} },
        setTimeout,
        clearTimeout,
        performance,
        AbortController,
        FormData: class FormData {},
        fetch,
        window: {},
        Knack: {
            application_id: 'app_1',
            getUserToken: () => 'token',
            getUserRoleNames: () => [],
            showSpinner() {},
            hideSpinner() {},
        },
        ...globalsOverride,
    });
    vm.runInContext(`${classSource}\nthis.KnackAPI = KnackAPI;`, context);
    return { KnackAPI: context.KnackAPI, starts };
}

/** Largest number of request starts inside any rolling one-second window. */
function peakPerSecond(starts) {
    const times = starts.map((call) => call.at).sort((a, b) => a - b);
    let peak = 0;
    for (let i = 0, j = 0; i < times.length; i += 1) {
        while (times[i] - times[j] >= 1000) j += 1;
        peak = Math.max(peak, i - j + 1);
    }
    return peak;
}

const ok = () => ({ status: 200 });

test('three clients sending reads and writes together stay under 10 requests a second between them', async () => {
    const { KnackAPI, starts } = loadKnackApi(ok);
    const clients = [new KnackAPI(), new KnackAPI({ retryOnStatus: [429] }), new KnackAPI()];
    const url = (n) => `https://api.knack.com/v1/pages/scene_1/views/view_1/records/${n}`;

    const work = [];
    clients.forEach((client, clientIndex) => {
        for (let n = 0; n < 4; n += 1) {
            work.push(client._request(url(`${clientIndex}-get-${n}`), { method: 'GET' }));
            work.push(client._enqueueWrite(() => client._request(url(`${clientIndex}-put-${n}`), { method: 'PUT', body: '{}' })));
        }
    });
    await Promise.all(work);

    assert.equal(starts.length, 24);
    // 8 a second, plus one for a start that event-loop lag pushes into the next window; Knack's limit is 10.
    assert.ok(peakPerSecond(starts) <= KnackAPI.DEFAULT_SHARED_RATE_PER_SECOND + 1, `peak was ${peakPerSecond(starts)} a second`);
    // Releases are spaced out, not sent in bursts of 8. The median gap is used because a timer that fires late
    // on a busy machine lets out the slot it missed straight away, giving one short gap.
    const gaps = starts.slice(1).map((call, index) => call.at - starts[index].at).sort((a, b) => a - b);
    const medianGap = gaps[Math.floor(gaps.length / 2)];
    assert.ok(medianGap >= 1000 / KnackAPI.DEFAULT_SHARED_RATE_PER_SECOND - 10, `median gap between starts was ${medianGap}ms`);
});

test('in a hidden tab, the first release after a 429 pause is one request, not a catch-up burst', async () => {
    // Hidden-tab timers run on one-second boundaries, so even the pause timer fires late (here by 600 ms).
    const { KnackAPI, starts } = loadKnackApi(({ index }) => (index === 0 ? { status: 429 } : { status: 200 }), 5, {
        setTimeout: (fn, ms) => setTimeout(fn, Math.max(ms, 1000) + 600),
    });
    const client = new KnackAPI();
    const work = [client._request('https://api.knack.com/v1/limited', { method: 'GET' })];
    await new Promise((resolve) => setTimeout(resolve, 50)); // let the 429 come back and start the pause
    for (let n = 0; n < 6; n += 1) work.push(client._request(`https://api.knack.com/v1/${n}`, { method: 'GET' }));
    await Promise.all(work);

    const afterPause = starts.slice(1);
    assert.equal(afterPause.length, 7);
    assert.ok(afterPause[1].at - afterPause[0].at >= 100, `the first two starts after the pause were ${afterPause[1].at - afterPause[0].at}ms apart`);
});

test('a 429 on one client holds the other clients for at least the 429 delay and the retry succeeds', async () => {
    const { KnackAPI, starts } = loadKnackApi(({ index }) => (index === 0 ? { status: 429 } : { status: 200 }));
    const first = new KnackAPI();
    const second = new KnackAPI();

    const firstResult = first._request('https://api.knack.com/v1/a', { method: 'PUT', body: '{}' });
    await new Promise((resolve) => setTimeout(resolve, 80)); // let the 429 come back
    const secondResult = second._request('https://api.knack.com/v1/b', { method: 'GET' });
    await Promise.all([firstResult, secondResult]);

    const rateLimitedAt = starts[0].at;
    const later = starts.slice(1);
    assert.equal(later.length, 2);
    later.forEach((call) => assert.ok(call.at - rateLimitedAt >= 1000, `${call.method} started ${call.at - rateLimitedAt}ms after the 429`));
});

test('Retry-After on a 429 lengthens the shared pause', async () => {
    const { KnackAPI, starts } = loadKnackApi(({ index }) => (index === 0 ? { status: 429, headers: { 'Retry-After': '2' } } : { status: 200 }));
    const client = new KnackAPI();
    await client._request('https://api.knack.com/v1/a', { method: 'GET' });
    assert.ok(starts[1].at - starts[0].at >= 2000, `retried after ${starts[1].at - starts[0].at}ms`);
});

test('setSharedRatePerSecond changes the budget for every client', async () => {
    const { KnackAPI, starts } = loadKnackApi(ok, 5);
    KnackAPI.setSharedRatePerSecond(3);
    const clients = [new KnackAPI(), new KnackAPI()];
    await Promise.all(Array.from({ length: 9 }, (_, n) => clients[n % 2]._request(`https://api.knack.com/v1/${n}`, { method: 'GET' })));
    assert.ok(starts[8].at - starts[0].at >= 2600, `9 requests took ${starts[8].at - starts[0].at}ms`);
    // One extra allowed for a start that event-loop lag pushes into the next window.
    assert.ok(peakPerSecond(starts) <= 4, `peak was ${peakPerSecond(starts)} a second`);
});

test('setSharedRatePerSecond refuses a rate below 1 or not a number', () => {
    const { KnackAPI } = loadKnackApi(ok);
    [0, -2, 2.7, null, '', 'fast', Infinity, NaN].forEach((rate) => {
        assert.throws(() => KnackAPI.setSharedRatePerSecond(rate), /whole number of at least 1/, `rate ${rate}`);
    });
});

test('in a hidden tab, where timers fire at most once a second, each firing lets out the slots it missed', async () => {
    const { KnackAPI, starts } = loadKnackApi(ok, 5, {
        setTimeout: (fn, ms) => setTimeout(fn, Math.max(ms, 1000)),
    });
    const client = new KnackAPI();
    await Promise.all(Array.from({ length: 16 }, (_, n) => client._request(`https://api.knack.com/v1/${n}`, { method: 'GET' })));
    const tookMs = starts[15].at - starts[0].at;
    assert.ok(tookMs < 4000, `16 requests took ${tookMs}ms (one a second would take 15s)`);
    assert.ok(peakPerSecond(starts) <= KnackAPI.DEFAULT_SHARED_RATE_PER_SECOND + 1, `peak was ${peakPerSecond(starts)} a second`);
});

test('a long Retry-After pauses other clients for no longer than retry429MaxDelayMs', async () => {
    const { KnackAPI, starts } = loadKnackApi(({ index }) => (index === 0 ? { status: 429, headers: { 'Retry-After': '3600' } } : { status: 200 }));
    const noRetry = new KnackAPI({ retryOnStatus: [], retry429MaxDelayMs: 1500 });
    const other = new KnackAPI();

    await assert.rejects(noRetry._request('https://api.knack.com/v1/a', { method: 'PUT', body: '{}' }), { status: 429 });
    await other._request('https://api.knack.com/v1/b', { method: 'GET' });
    const waitedMs = starts[1].at - starts[0].at;
    assert.ok(waitedMs >= 1400 && waitedMs < 3000, `the other client waited ${waitedMs}ms`);
});

test('a client that retries 429s fails at once when Retry-After is longer than retry429MaxDelayMs', async () => {
    const { KnackAPI, starts } = loadKnackApi(() => ({ status: 429, headers: { 'Retry-After': '3600' } }));
    const client = new KnackAPI({ retry429MaxDelayMs: 1500 });

    const startedAt = performance.now();
    await assert.rejects(client._request('https://api.knack.com/v1/a', { method: 'GET' }), (error) => {
        assert.equal(error.status, 429);
        assert.equal(error.retryAfterMs, 3600 * 1000);
        return true;
    });
    assert.equal(starts.length, 1, 'no retry was sent');
    assert.ok(performance.now() - startedAt < 1000, `failed after ${performance.now() - startedAt}ms`);
});

test('a client still retries a 429 whose Retry-After is within retry429MaxDelayMs', async () => {
    const { KnackAPI, starts } = loadKnackApi(({ index }) => (index === 0 ? { status: 429, headers: { 'Retry-After': '1' } } : { status: 200 }));
    const client = new KnackAPI({ retry429MaxDelayMs: 1500 });
    await client._request('https://api.knack.com/v1/a', { method: 'GET' });
    assert.equal(starts.length, 2);
});

test('a 429 on a client set to fail fast still pauses the other clients for the 429 floor', async () => {
    const { KnackAPI, starts } = loadKnackApi(({ index }) => (index === 0 ? { status: 429 } : { status: 200 }));
    const failFast = new KnackAPI({ retryOnStatus: [], retryDelayMax: 0 });
    const other = new KnackAPI();

    await assert.rejects(failFast._request('https://api.knack.com/v1/a', { method: 'PUT', body: '{}' }), { status: 429 });
    await other._request('https://api.knack.com/v1/b', { method: 'GET' });
    assert.ok(starts[1].at - starts[0].at >= 1000, `the other client waited ${starts[1].at - starts[0].at}ms`);
});
