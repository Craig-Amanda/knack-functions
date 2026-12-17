const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../knackFunctions.js'), 'utf8');
const sliceBlock = (start) => {
    const from = source.indexOf(start);
    assert.notEqual(from, -1, `missing ${start}`);
    return source.slice(from, source.indexOf('\n}\n', from) + 3);
};
const sliceLine = (start) => {
    const from = source.indexOf(start);
    assert.notEqual(from, -1, `missing ${start}`);
    return source.slice(from, source.indexOf('\n', from) + 1);
};

const code = [
    sliceLine('const BULK_ACTION_FORM_NOTICE_OPEN_MAX'),
    sliceLine('const BULK_ACTION_REOPEN_BASKET_WAIT_MS'),
    sliceBlock('function escapeHtml('),
    sliceBlock('function bulkActionNormaliseLabelText('),
    sliceBlock('function bulkActionBuildFormNoticeItemList('),
    sliceBlock('function bulkActionRestoreHashState('),
    sliceBlock('function bulkActionReopenSourceModal('),
].join('\n');

/**
 * Builds a sandbox with stand-ins for Knack's router, the page and the controller store.
 * @param {Object} [options={}] - `hash` (current location hash) and `viewsOnPage` (view ids present).
 * @returns {Object} The sandbox, with `navigations`, `timers` and `runTimers()` for assertions.
 */
function makeSandbox({ hash = '#home/', viewsOnPage = [] } = {}) {
    const timers = [];
    const sandbox = {
        navigations: [],
        timers,
        viewsOnPage: new Set(viewsOnPage),
        bulkActionControllerStore: new Map(),
        knackValueResolver: { toStringSafe: (value) => (value === null || value === undefined ? '' : String(value)) },
        knackNavigator: { normalizeViewId: (value) => String(value || '') },
        Date,
    };
    sandbox.window = {
        location: { hash },
        setTimeout: (fn) => { timers.push(fn); return timers.length; },
    };
    sandbox.Knack = {
        router: { navigate: (target, trigger) => sandbox.navigations.push({ target, trigger }) },
        setHashVars: () => {},
    };
    sandbox.bulkActionFindViewRoot = (viewId) => (sandbox.viewsOnPage.has(viewId) ? {} : null);
    sandbox.runTimers = () => {
        while (timers.length) timers.shift()();
    };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);
    return sandbox;
}

const modalState = {
    sourceInModal: true,
    sourceViewId: 'view_2245',
    sourceHashPath: '#venues2/update-venue-times/abc/',
    sourceHashQuery: '',
};

test('form notice lists basket items, escaped, open for a few items', () => {
    const sandbox = makeSandbox();
    const html = sandbox.bulkActionBuildFormNoticeItemList({ recordLabels: ['Thu - 01/04/2027', '<b>Sat</b> & Sun', ''] });
    assert.match(html, /<details class="knackBulkActionFormNoticeItems" open>/);
    assert.match(html, /Basket items \(2\)/);
    assert.match(html, /<li>Thu - 01\/04\/2027<\/li>/);
    assert.match(html, /<li>Sat &amp; Sun<\/li>/);
});

test('form notice folds the list away for many items and shows nothing without labels', () => {
    const sandbox = makeSandbox();
    const many = sandbox.bulkActionBuildFormNoticeItemList({ recordLabels: ['a', 'b', 'c', 'd', 'e', 'f'] });
    assert.match(many, /<details class="knackBulkActionFormNoticeItems">/);
    assert.equal(sandbox.bulkActionBuildFormNoticeItemList({}), '');
    assert.equal(sandbox.bulkActionBuildFormNoticeItemList({ recordLabels: [] }), '');
});

test('restoring the hash only re-renders when asked', () => {
    const sandbox = makeSandbox();
    sandbox.bulkActionRestoreHashState({ path: '#a/', query: 'x=1' });
    sandbox.bulkActionRestoreHashState({ path: '#b/', rerender: true });
    assert.deepEqual(JSON.parse(JSON.stringify(sandbox.navigations)), [
        { target: 'a/?x=1', trigger: false },
        { target: 'b/', trigger: true },
    ]);
});

test('a grid on a normal page is left alone', () => {
    const sandbox = makeSandbox();
    assert.equal(sandbox.bulkActionReopenSourceModal({ ...modalState, sourceInModal: false }), false);
    assert.equal(sandbox.navigations.length, 0);
});

test('a grid in a modal that is still on screen is left alone', () => {
    const sandbox = makeSandbox({ viewsOnPage: ['view_2245'] });
    assert.equal(sandbox.bulkActionReopenSourceModal(modalState), false);
    assert.equal(sandbox.navigations.length, 0);
});

test('a grid in a modal that has gone is reopened, and its basket opened when items are left', () => {
    const sandbox = makeSandbox();
    assert.equal(sandbox.bulkActionReopenSourceModal(modalState), true);
    assert.deepEqual(JSON.parse(JSON.stringify(sandbox.navigations)), [{ target: 'venues2/update-venue-times/abc/', trigger: true }]);

    let opened = 0;
    sandbox.bulkActionControllerStore.set('view_2245', {
        basketItems: [{ recordId: 'r1' }],
        resolveViewElement: () => ({}),
        openBasket: () => { opened += 1; },
    });
    sandbox.runTimers();
    assert.equal(opened, 1);
});

test('an empty basket is not opened after the grid is reopened', () => {
    const sandbox = makeSandbox();
    sandbox.bulkActionReopenSourceModal(modalState);
    let opened = 0;
    sandbox.bulkActionControllerStore.set('view_2245', {
        basketItems: [],
        resolveViewElement: () => ({}),
        openBasket: () => { opened += 1; },
    });
    sandbox.runTimers();
    assert.equal(opened, 0);
});
