const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const source = fs.readFileSync(path.join(__dirname, '../knackFunctions.js'), 'utf8');
const sliceBlock = (start) => {
    const from = source.indexOf(start);
    assert.notEqual(from, -1, `missing ${start}`);
    return source.slice(from, source.indexOf('\n}\n', from) + 3);
};
const pageSource = [
    'function bulkActionUniqueStrings(',
    'function createBulkActionStorageAdapter(',
    'function resolveDefaultBulkActionAppId(',
    'function bulkActionNormaliseLabelText(',
    'function bulkActionNormalizeBasketItems(',
    'function createBulkActionBasketStore(',
    'function bulkActionGetSelectionChangeHandler(',
    'function bulkActionGetRowCheckboxRecordId(',
    'function bulkActionIsSelectableGridDataRow(',
    'function bulkActionGetSelectableRowCheckboxes(',
    'function bulkActionRemoveNonSelectableRowCheckboxes(',
    'function ensureBulkActionCheckboxes(',
    'class BulkActionGridController {',
].map(sliceBlock).join('\n');

// Stand-ins for Knack, KTL and the toolbar/modal UI. The KTL stub keeps KTL's handler rules: row and
// master handlers are stored on the element and de-duplicated by reference, the listeners are bound
// once, and the shift-click handler is bound once per view element.
const harness = `
const bulkActionControllerStore = new Map();
const bulkActionSelectionChangeHandlers = new Map();
const knackValueResolver = { toStringSafe: (value) => (value === null || value === undefined ? '' : String(value)) };
const knackNavigator = { normalizeViewId: (value) => String(value || '') };
const bulkActionFindViewRoot = (viewId) => document.getElementById(viewId);
const ensureBulkActionBaseStyles = () => {};
const ensureBulkActionControllerLifecycleBinding = () => {};
const registerBulkActionFormReplicateWorkflow = () => {};
const ROW_CLASS = 'knackBulkRowCheckbox';
const MASTER_CLASS = 'knackBulkMasterCheckbox';
const stored = new Map();
const memoryStorage = {
    getItem: (key) => (stored.has(key) ? stored.get(key) : null),
    setItem: (key, value) => stored.set(key, String(value)),
    removeItem: (key) => stored.delete(key),
};

window.syncCalls = 0;
window.labelSuffix = '';
window.ktl = { views: { addCheckboxesToTable(viewId, cfg) {
    const view = document.getElementById(viewId);
    const addHandler = (target, key, handler) => {
        if (typeof handler !== 'function') return;
        target[key] = target[key] || [];
        if (!target[key].includes(handler)) target[key].push(handler);
    };
    const headRow = view.querySelector('thead tr');
    let master = headRow.querySelector('input');
    if (!master) {
        master = document.createElement('input');
        master.type = 'checkbox';
        master.className = MASTER_CLASS;
        headRow.prepend(document.createElement('th'));
        headRow.firstChild.appendChild(master);
    }
    addHandler(master, '_handlers', cfg.onMasterChange);
    if (!master.dataset.bound) {
        master.dataset.bound = '1';
        master.addEventListener('change', () => {
            view.querySelectorAll('tbody input').forEach((cb) => { cb.checked = master.checked; });
            master._handlers.forEach((handler) => handler());
        });
    }
    view.querySelectorAll('tbody tr').forEach((row) => {
        if (row.querySelector('input')) return;
        const td = document.createElement('td');
        td.innerHTML = '<input type="checkbox" class="' + ROW_CLASS + '">';
        row.prepend(td);
    });
    addHandler(view, '_ktlRowChangeHandlers', cfg.onRowChange);
    if (!view.dataset.ktlRowChangeBound) {
        view.dataset.ktlRowChangeBound = '1';
        view.addEventListener('change', (event) => {
            if (!event.target.matches('tbody input')) return;
            view._ktlRowChangeHandlers.forEach((handler) => handler());
        });
    }
    if (!view._shiftClickHandler) view._shiftClickHandler = cfg.shiftClickChangeHandler;
} } };

// Mirrors a Knack render: the view element stays, the table body is replaced and a new controller mounts.
window.renderPage = (recordIds) => {
    const view = document.getElementById('view_1');
    view.innerHTML = '<table><thead><tr><th>Name</th></tr></thead><tbody>'
        + recordIds.map((id) => '<tr id="' + id + '"><td>' + id + '</td></tr>').join('')
        + '</tbody></table>';
    const controller = Object.create(BulkActionGridController.prototype);
    Object.assign(controller, {
        viewId: 'view_1',
        rowRecords: recordIds.map((id) => ({ id })),
        labelFieldIds: [],
        actions: [],
        bulkActionsApi: { getRecordLabel: (record) => 'Label ' + record.id + window.labelSuffix },
        bulkActionConfig: { selection: { scope: 'ktlCheckbox', rowCheckboxClass: ROW_CLASS, masterCheckboxClass: MASTER_CLASS } },
        recordById: new Map(),
        labelById: new Map(),
        basketStore: createBulkActionBasketStore({ appId: 'test', viewId: 'view_1', ttlMs: 0, storage: memoryStorage }),
        renderButtonBar() {},
        syncBasketUi() {},
        updateButtonsDisabledState() {},
    });
    const sync = controller.syncSelectionFromDom;
    controller.syncSelectionFromDom = function () { window.syncCalls += 1; return sync.call(this); };
    controller.basketItems = controller.basketStore.getItems();
    return controller.init();
};

const setRow = (id, checked) => {
    const checkbox = document.querySelector('#view_1 tr[id="' + id + '"] input');
    checkbox.checked = checked;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
};
window.tick = (id) => setRow(id, true);
window.untick = (id) => setRow(id, false);
window.setMaster = (checked) => {
    const master = document.querySelector('#view_1 thead input');
    master.checked = checked;
    master.dispatchEvent(new Event('change'));
};
window.basketIds = () => bulkActionControllerStore.get('view_1').basketItems.map((item) => item.recordId);
window.storedBasketIds = () => JSON.parse(memoryStorage.getItem('KNACK_BULK_test_view_1_basket')).items.map((item) => item.recordId);
window.checkedIds = () => Array.from(document.querySelectorAll('#view_1 tbody input:checked')).map((cb) => cb.closest('tr').id);
`;

let browser;
let page;

before(async () => {
    browser = await chromium.launch();
});

after(async () => {
    await browser?.close();
});

const loadHarness = async () => {
    await page?.close();
    page = await browser.newPage();
    await page.setContent('<div id="view_1"></div>');
    await page.addScriptTag({ content: `${pageSource}\n${harness}` });
};

test('ticking a row on another page keeps the basket items from earlier pages', async () => {
    await loadHarness();
    const result = await page.evaluate(() => {
        const steps = {};
        window.renderPage(['r1', 'r2', 'r3']);
        window.tick('r1');
        window.tick('r2');
        steps.page1 = window.basketIds();

        window.renderPage(['r4', 'r5', 'r6']);
        steps.page2Loaded = window.basketIds();
        window.tick('r4');
        steps.page2Ticked = window.basketIds();
        window.untick('r4');
        steps.page2Unticked = window.basketIds();

        window.renderPage(['r1', 'r2', 'r3']);
        steps.page1Rechecked = window.checkedIds();
        window.untick('r1');
        steps.page1Unticked = window.basketIds();
        steps.stored = window.storedBasketIds();
        steps.label = window.renderPage(['r7']).basketItems.find((item) => item.recordId === 'r2').label;
        return steps;
    });

    assert.deepEqual(result.page1, ['r1', 'r2']);
    assert.deepEqual(result.page2Loaded, ['r1', 'r2']);
    assert.deepEqual(result.page2Ticked, ['r1', 'r2', 'r4']);
    assert.deepEqual(result.page2Unticked, ['r1', 'r2']);
    assert.deepEqual(result.page1Rechecked, ['r1', 'r2']);
    assert.deepEqual(result.page1Unticked, ['r2']);
    assert.deepEqual(result.stored, ['r2']);
    assert.equal(result.label, 'Label r2', 'off-page items keep the label captured on their own page');
});

test('select-all and clear-all only change the current page rows', async () => {
    await loadHarness();
    const result = await page.evaluate(() => {
        window.renderPage(['r1', 'r2', 'r3']);
        window.tick('r2');
        window.renderPage(['r4', 'r5']);
        window.setMaster(true);
        const afterSelectAll = window.basketIds();
        window.setMaster(false);
        return { afterSelectAll, afterClearAll: window.basketIds() };
    });

    assert.deepEqual(result.afterSelectAll, ['r2', 'r4', 'r5']);
    assert.deepEqual(result.afterClearAll, ['r2']);
});

test('ticked rows on the current page take their label from the latest render', async () => {
    await loadHarness();
    const result = await page.evaluate(() => {
        window.renderPage(['r1', 'r2']);
        window.tick('r1');
        window.labelSuffix = ' (edited)';
        window.renderPage(['r1', 'r2']);
        window.tick('r2');
        return window.renderPage(['r3']).basketItems.map((item) => item.label);
    });

    assert.deepEqual(result, ['Label r1 (edited)', 'Label r2 (edited)']);
});

test('re-rendering the same view element does not stack selection handlers', async () => {
    await loadHarness();
    const result = await page.evaluate(() => {
        window.renderPage(['r1', 'r2']);
        window.renderPage(['r3', 'r4']);
        window.renderPage(['r5', 'r6']);
        window.syncCalls = 0;
        window.tick('r5');
        const view = document.getElementById('view_1');
        return {
            syncCalls: window.syncCalls,
            rowHandlers: view._ktlRowChangeHandlers.length,
            shiftClickSharesRowHandler: view._shiftClickHandler === view._ktlRowChangeHandlers[0],
        };
    });

    assert.equal(result.syncCalls, 1);
    assert.equal(result.rowHandlers, 1);
    assert.equal(result.shiftClickSharesRowHandler, true);
});

test('form replication passes the stored source record for basket items from another page', async () => {
    const vm = require('node:vm');
    const context = vm.createContext({
        knackValueResolver: { toStringSafe: (value) => (value === null || value === undefined ? '' : String(value)) },
        bulkActionIsPlainObject: (value) => !!value && typeof value === 'object' && !Array.isArray(value),
    });
    vm.runInContext(`${sliceBlock('async function bulkActionPrepareReplicateOperations(')}\nthis.prepare = bulkActionPrepareReplicateOperations;`, context);

    const seen = {};
    await context.prepare({
        mode: 'update',
        remainingIds: ['r1', 'r4'],
        action: { dataCallback: (payload, { targetId, sourceRecord }) => { seen[targetId] = sourceRecord?.name || null; } },
        sourceController: {
            recordById: new Map([['r4', { id: 'r4', name: 'on this page' }]]),
            basketItems: [{ recordId: 'r1', sourceRecord: { id: 'r1', name: 'from page 1' } }, { recordId: 'r4' }],
        },
    });

    assert.deepEqual(seen, { r1: 'from page 1', r4: 'on this page' });
});
