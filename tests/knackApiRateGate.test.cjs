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
 */
function loadKnackApi(respond, latencyMs = 40) {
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
    // Releases are spaced out, not sent in bursts of 8. A late start (event-loop lag) shortens the gap after it.
    const gaps = starts.slice(1).map((call, index) => call.at - starts[index].at);
    assert.ok(Math.min(...gaps) >= 1000 / KnackAPI.DEFAULT_SHARED_RATE_PER_SECOND - 10, `closest starts were ${Math.min(...gaps)}ms apart`);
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
    assert.ok(peakPerSecond(starts) <= 3, `peak was ${peakPerSecond(starts)} a second`);
});
