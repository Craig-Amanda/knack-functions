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
    sliceBlock('function bulkActionGetCurrentHashState('),
    sliceBlock('function bulkActionRestoreHashState('),
    sliceBlock('function bulkActionHashPathSegments('),
    sliceBlock('function bulkActionSourceReturnKind('),
    sliceLine('const BULK_ACTION_REOPEN_HASH_SETTLE_MS'),
    sliceBlock('function bulkActionWaitToLeaveFormPage('),
    sliceBlock('function bulkActionIsSourceModalFormClose('),
    sliceBlock('function bulkActionShouldReopenAfterFormClose('),
    sliceBlock('function bulkActionApplyBasketItemFailure('),
    sliceBlock('function bulkActionRecordBasketItemFailure('),
    sliceBlock('function bulkActionReopenSourceModal('),
].join('\n');

/**
 * Builds a sandbox with stand-ins for Knack's router, the page and the controller store.
 * @param {Object} [options={}] - `hash` (current location hash) and `viewsOnPage` (view ids present).
 * @returns {Object} The sandbox, with `navigations`, `timers` and `runTimers()` for assertions.
 */
function makeSandbox({ hash = '#venues2/', viewsOnPage = [] } = {}) {
    const timers = [];
    const sandbox = {
        navigations: [],
        timers,
        viewsOnPage: new Set(viewsOnPage),
        bulkActionControllerStore: new Map(),
        knackValueResolver: { toStringSafe: (value) => (value === null || value === undefined ? '' : String(value)) },
        knackNavigator: { normalizeViewId: (value) => String(value || '') },
        classifyBulkActionFailure: (error) => ({ type: 'validation', message: String(error?.message || error) }),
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

test('where the address is relative to the grid page', () => {
    const sandbox = makeSandbox();
    const source = '#venues2/update-venue-times/abc/';
    assert.equal(sandbox.bulkActionSourceReturnKind('#venues2/', source), 'parent');
    assert.equal(sandbox.bulkActionSourceReturnKind('#venues2', source), 'parent');
    assert.equal(sandbox.bulkActionSourceReturnKind('#venues2/update-venue-times/abc', source), 'source');
    assert.equal(sandbox.bulkActionSourceReturnKind('#venues2/update-venue-times/abc/bulk-request-venue-times/', source), 'inside');
    assert.equal(sandbox.bulkActionSourceReturnKind('#venues2/venue-details/xyz/', source), 'elsewhere');
    assert.equal(sandbox.bulkActionSourceReturnKind('#home/', source), 'elsewhere');
    assert.equal(sandbox.bulkActionSourceReturnKind('#venues2/', ''), 'elsewhere');
});

test('the grid is not reopened after the back button or a link to another page', () => {
    const onGridPage = makeSandbox({ hash: '#venues2/update-venue-times/abc/' });
    assert.equal(onGridPage.bulkActionReopenSourceModal(modalState), false);
    assert.equal(onGridPage.navigations.length, 0);

    const elsewhere = makeSandbox({ hash: '#venues2/venue-details/xyz/' });
    assert.equal(elsewhere.bulkActionReopenSourceModal(modalState), false);
    assert.equal(elsewhere.navigations.length, 0);
});

test('waits while Knack is still on the form page, then stops once it has left', async () => {
    const sandbox = makeSandbox({ hash: '#venues2/update-venue-times/abc/bulk-request-venue-times/' });
    let settled = false;
    const waiting = sandbox.bulkActionWaitToLeaveFormPage(modalState).then(() => { settled = true; });

    sandbox.timers.shift()();
    await Promise.resolve();
    assert.equal(settled, false, 'still on the form page, so it keeps waiting');

    sandbox.window.location.hash = '#venues2/';
    sandbox.runTimers();
    await waiting;
    assert.equal(settled, true);
});

test('a modal close only counts as the form closing once the form has rendered and gone', () => {
    const sandbox = makeSandbox();
    const rendered = { ...modalState, tokenVerifiedAt: 123 };
    // The grid's own modal closing as the form opens: the form hasn't rendered yet.
    assert.equal(sandbox.bulkActionIsSourceModalFormClose(modalState, { activeFormVisible: false }), false);
    assert.equal(sandbox.bulkActionIsSourceModalFormClose(rendered, { activeFormVisible: true }), false);
    assert.equal(sandbox.bulkActionIsSourceModalFormClose(rendered, { activeFormVisible: false }), true);
    assert.equal(sandbox.bulkActionIsSourceModalFormClose({ ...rendered, sourceInModal: false }, {}), false);
});

test('only a cancel reopens the grid, not a submit or a grid on a normal page', () => {
    const sandbox = makeSandbox();
    assert.equal(sandbox.bulkActionShouldReopenAfterFormClose(modalState), true);
    assert.equal(sandbox.bulkActionShouldReopenAfterFormClose({ ...modalState, submitting: true }), false);
    assert.equal(sandbox.bulkActionShouldReopenAfterFormClose({ ...modalState, sourceInModal: false }), false);
});

test('a failure is written to the basket store when the grid controller is gone', () => {
    const sandbox = makeSandbox();
    let items = [{ recordId: 'r1' }, { recordId: 'r2' }];
    const store = { getItems: () => items, setItems: (next) => { items = next; return next; } };
    sandbox.bulkActionRecordBasketItemFailure({ store, recordId: 'r2', error: new Error('Date is required') });
    assert.deepEqual(JSON.parse(JSON.stringify(items)), [
        { recordId: 'r1' },
        { recordId: 'r2', failureType: 'validation', failureMessage: 'Date is required' },
    ]);
});

test('a failure goes through the grid controller when it is on screen', () => {
    const sandbox = makeSandbox();
    const calls = [];
    const store = { getItems: () => { throw new Error('store should not be used'); }, setItems: () => {} };
    const controller = { setBasketItemFailure: (id, error) => calls.push([id, error.message]) };
    sandbox.bulkActionRecordBasketItemFailure({ controller, store, recordId: 'r1', error: new Error('boom') });
    assert.deepEqual(calls, [['r1', 'boom']]);
});
