const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const source = fs.readFileSync(path.join(__dirname, '../knackFunctions.js'), 'utf8');
const sliceFrom = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const navigator = sliceFrom('class KnackNavigator {', '\nconst knackNavigator = ');
const helper = sliceFrom('function hideEmptyGridColumns(viewId', '\n}\n') + '\n}';

// A jobs grid with KTL's checkbox column, a field column and two page-link columns with no field,
// whose display rules remove the link on rows where it doesn't apply (as on view_3146).
const linkCell = (text) => `<td class="kn-table-link" data-column-label="x"><span class="col-n">${text}</span></td>`;
const row = (survey, materials, notes = '') => `<tr>
  <td class="ktlCheckboxCell"><input type="checkbox"></td>
  <td class="field_1">Job</td>
  ${linkCell(survey)}${linkCell(materials)}
  <td class="field_2">${notes}</td>
</tr>`;
const tableHtml = (rows) => `<div id="view_1"><table>
  <colgroup><col><col><col><col><col></colgroup>
  <thead><tr>
    <th class="ktlCheckboxHeader"></th>
    <th class="field_1"><span class="table-fixed-label"><a>Property</a></span></th>
    <th><span class="table-fixed-label">Survey Form</span></th>
    <th><span class="table-fixed-label">Materials</span></th>
    <th class="field_2"><span class="table-fixed-label">Notes</span></th>
  </tr></thead>
  <tbody>${rows}</tbody>
</table></div>`;

const run = async (page, rows, refs) => {
    await page.setContent(tableHtml(rows));
    await page.addScriptTag({ content: `
        window.Knack = { views: { view_1: { model: { view: { columns: [
            { field: { key: 'field_1' }, header: 'Property', type: 'field' },
            { header: 'Survey Form', type: 'link' },
            { header: 'Materials', type: 'link' },
            { field: { key: 'field_2' }, header: 'Notes', type: 'field' },
        ] } } } } };
        ${navigator}
        const knackNavigator = new KnackNavigator();
        ${helper}
    ` });
    return page.evaluate((columnRefs) => {
        hideEmptyGridColumns('view_1', columnRefs);
        const hidden = (el) => el.style.display === 'none';
        return [...document.querySelectorAll('thead th')].map((th, i) => ({
            header: th.textContent.trim(),
            hidden: hidden(th)
                && [...document.querySelectorAll('tbody tr')].every((tr) => !tr.children[i] || hidden(tr.children[i]))
                && hidden(document.querySelectorAll('colgroup col')[i]),
            shown: !hidden(th) && !hidden(document.querySelectorAll('colgroup col')[i]),
        })).filter((col) => col.hidden || !col.shown).map((col) => col.header);
    }, refs);
};

test('hides empty header-only and field columns, keeps columns with a value', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
        const page = await browser.newPage();

        // No row has a link: both link columns go; Notes has a value so stays.
        assert.deepEqual(await run(page, row('\n  ', '') + row('', '', 'note'), ['Survey Form', 'materials', 'field_2']), ['Survey Form', 'Materials']);

        // One row shows Survey Form: only Materials goes.
        assert.deepEqual(await run(page, row('Survey Form', '') + row('', ''), ['Survey Form', 'Materials']), ['Materials']);

        // An icon-only link has no text but still counts as a value.
        assert.deepEqual(await run(page, row('<a><i class="fa fa-file"></i></a>', '') + row('', ''), ['Survey Form', 'Materials']), ['Materials']);

        // Field ids still work, with or without the prefix.
        assert.deepEqual(await run(page, row('', '') + row('', ''), [2]), ['Notes']);

        // Unknown headers are ignored; group rows don't count as data.
        const groupRow = '<tr class="kn-table-group"><td colspan="5">Group</td></tr>';
        assert.deepEqual(await run(page, groupRow + row('Survey Form', 'Materials'), ['No Such Column', 'Survey Form']), []);

        // A table with no rows (or only Knack's no-data row) keeps its headers.
        assert.deepEqual(await run(page, '<tr class="kn-tr-nodata"><td colspan="5">No data</td></tr>', ['Survey Form', 'field_2']), []);
    } finally {
        await browser.close();
    }
});
