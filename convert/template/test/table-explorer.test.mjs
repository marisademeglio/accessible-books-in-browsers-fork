import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="webbook-escape-container"></div><main></main></body></html>', { url: 'https://books.example/chapter.html' });
for (const name of ['window', 'document', 'localStorage', 'sessionStorage', 'CustomEvent', 'Node', 'HTMLElement', 'Element']) globalThis[name] = dom.window[name];
dom.window.Element.prototype.scrollIntoView = () => {};
dom.window.scrollBy = () => {};
const { initTableExplorer, tableGrid } = await import('../src/js/table-explorer.js');
const { getActions, runAction } = await import('../src/js/reader-actions.js');
initTableExplorer();
const words = () => document.querySelector('.webbook-explorer-words').textContent;
const press = id => { runAction(id); return words(); };
const click = text => { Array.from(document.querySelectorAll('#webbook-explorer button')).find(button => button.textContent === text).click(); return words(); };
async function explore(html) {
    document.querySelector('main').innerHTML = html;
    runAction('explore-table');
    await new Promise(resolve => setTimeout(resolve, 5));
    return document.querySelector('#webbook-explorer h2')?.textContent;
}

test('headers are said for the row or column moved to, and edges stay put', async () => {
    assert.equal(await explore(`<table><caption>Table 2.1 Sizes</caption><thead><tr><th>Name</th><th>Size</th></tr></thead>
        <tbody><tr><th scope="row">One</th><td>12</td></tr><tr><th scope="row">Two</th><td></td></tr></tbody></table>`), 'Explore table 2.1');
    assert.equal(words(), 'Name');
    assert.equal(press('explorer-down'), 'row 2: One');
    assert.equal(press('explorer-right'), 'Size: 12');
    assert.equal(press('explorer-down'), 'Two: blank');
    assert.equal(press('explorer-right'), 'Last column.');
    assert.equal(document.querySelector('[data-webbook-explored]').textContent, '');
    assert.equal(click('Where am I?'), 'Row 3 of 3, column 2 of 2. Column: Size. Row: Two.');
    assert.equal(press('explorer-up'), 'One: 12');
    assert.equal(click('Read row'), 'Name: One; Size: 12');
    click('Done');
    assert.equal(document.querySelector('#webbook-explorer').hidden, true);
});

test('a first row not marked as headers is not said as one', async () => {
    assert.equal(await explore('<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>'), 'Explore table');
    assert.equal(press('explorer-right'), 'column 2: B');
    assert.equal(press('explorer-down'), 'row 2: D');
    click('Done');
});

test('cells that span are one stop', async () => {
    const table = '<table><tr><td rowspan="2">A</td><td colspan="2">B</td></tr><tr><td>C</td><td>D</td></tr></table>';
    await explore(table);
    assert.deepEqual(tableGrid(document.querySelector('table')).map(row => row.map(cell => cell.textContent)), [['A', 'B', 'B'], ['A', 'C', 'D']]);
    assert.equal(words(), 'A, across 2 rows');
    assert.equal(press('explorer-right'), 'column 2: B, across 2 columns');
    assert.equal(press('explorer-right'), 'Last column.');
    assert.equal(press('explorer-down'), 'row 2: C');
    assert.equal(press('explorer-left'), 'column 1: A, across 2 rows');
    click('Done');
});

test('a table with one row or column, or for layout, is not offered', () => {
    for (const html of ['<table><tr><td>A</td><td>B</td></tr></table>', '<table><tr><td>A</td></tr><tr><td>B</td></tr></table>',
        '<table role="presentation"><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>']) {
        document.querySelector('main').innerHTML = html;
        assert.equal(getActions().find(action => action.id === 'explore-table').isAvailable(), false);
    }
});
