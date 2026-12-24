// Exploring a table (explorer.js), a cell at a time. Moving to another column says its header, and
// moving to another row says the row's; without headers, their numbers. A first row that isn't marked
// as headers isn't taken for one: in the textbooks, many tables are only layout.

import { registerExplorer } from './explorer.js';
import { plainName } from './structure-context.js';
import { lastNarratedElement } from './narration-position.js';
import { canPlay } from './skippability.js';
import { mathText, prepareMathSpeech } from './math-speech.js';
import { currentSpeechElement, speechAvailable } from './speech-player.js';
import { collectSpeechPieces } from './speech-text.js';

const CELL = 'td, th';
// The table explored: its cells by row and column, and where the reader is in it
let grid = [], row = 0, column = 0;

export function initTableExplorer() {
    registerExplorer({
        id: 'table', name: 'table',
        key: 'KeyX', // free in the screen readers' and browsers' Alt+Shift letters used here
        all: () => Array.from(document.querySelectorAll('main table')).filter(explorable),
        explorable, beingRead, chosen, language, open, move, step, whereAmI, titleOf,
        here: () => ({ text: cellText(cell()), elements: [cell()] }),
        parts: () => [cell()],
        whereButton: true,
        close: () => { grid = []; },
        buttons: [
            { direction: 'up', text: 'Up', label: 'Up a row' },
            { direction: 'left', text: 'Left', label: 'Left a column' },
            { direction: 'right', text: 'Right', label: 'Right a column' },
            { direction: 'down', text: 'Down', label: 'Down a row' },
            { text: 'Read row', run: readRow }
        ]
    });
}

// More than one row and column: with only one, there's nothing to explore that reading on doesn't say
function explorable(table) {
    if (!table?.isConnected || table.parentElement.closest('table') || table.closest('[hidden], [aria-hidden="true"]')) return false;
    if (table.matches('[role="presentation"], [role="none"]') || !canPlay(table)) return false;
    return table.rows.length > 1 && Array.from(table.rows).some(tr => tr.cells.length > 1);
}

function outermost(element) {
    let table = element?.closest?.('main table');
    while (table?.parentElement.closest('table')) table = table.parentElement.closest('table');
    return table ?? null;
}

function beingRead() {
    const element = speechAvailable() ? currentSpeechElement() : lastNarratedElement();
    const table = outermost(element) ?? (speechAvailable() ? null : element?.querySelector('table'));
    return table && explorable(table) ? table : null;
}

// Focus can be on the box the table scrolls in
function chosen() {
    const selection = window.getSelection?.();
    const node = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).startContainer : null;
    const selected = outermost(node?.nodeType === 3 ? node.parentElement : node);
    if (selected) return selected;
    const active = document.activeElement;
    return outermost(active) ?? (active?.matches?.('.webbook-table-scroll') ? active.querySelector('table') : null);
}

function language(table) {
    return (cell() ?? table).closest('[lang]')?.getAttribute('lang') || document.documentElement.lang;
}

export function tableGrid(table) {
    const cells = Array.from(table.rows, () => []);
    Array.from(table.rows).forEach((tr, r) => {
        let c = 0;
        for (const cell of tr.cells) {
            while (cells[r][c]) c++;
            // rowspan="0" is the rest of the row group, which the page's own rows end
            const down = cell.rowSpan || cells.length - r;
            for (let y = r; y < Math.min(cells.length, r + down); y++) {
                for (let x = c; x < c + cell.colSpan; x++) cells[y][x] ??= cell;
            }
            c += cell.colSpan;
        }
    });
    return cells.filter(cells => cells.length);
}

const width = () => Math.max(...grid.map(cells => cells.length));
const cell = () => grid[row]?.[column] ?? null;

async function open(table) {
    // Words for equations in cells. Without them, a cell has its equations' alternatives or names.
    await prepareMathSpeech(table).catch(() => {});
    grid = tableGrid(table);
    // From the cell being read, if reading is in this table
    const element = speechAvailable() ? currentSpeechElement() : lastNarratedElement();
    const reading = element && table.contains(element) ? element.closest(CELL) : null;
    row = Math.max(0, grid.findIndex(cells => reading && cells.includes(reading)));
    column = reading ? Math.max(0, grid[row].indexOf(reading)) : 0;
    const title = titleOf(table);
    const count = (number, name) => `${number} ${name}${number === 1 ? '' : 's'}`;
    return { title, says: `${title}, ${count(grid.length, 'row')}, ${count(width(), 'column')}`, text: cellText(cell()), elements: [cell()] };
}

// "Explore table 5.1", from the number in the book's caption, or its caption, or just "table"
function titleOf(table) {
    const caption = table.caption ?? table.closest('figure, .table-wrap')?.querySelector('figcaption, .table-caption, .caption') ?? null;
    const name = plainName(caption);
    const number = /^table\s*([\p{L}]?[\p{N}]+(?:[.\-–][\p{N}]+)*)/iu.exec(name)?.[1];
    return number ? `Explore table ${number}` : name ? `Explore table ‘${name}’` : 'Explore table';
}

function words(element) {
    if (!element) return '';
    const text = collectSpeechPieces(element, canPlay, mathText).map(piece => piece.text).join(' ').trim();
    return text || Array.from(element.querySelectorAll('img[alt]'), img => img.alt.trim()).filter(Boolean).join(', ');
}

function cellText(element) {
    const text = words(element) || 'blank';
    const spans = [[element.colSpan, 'columns'], [element.rowSpan, 'rows']].filter(([count]) => count > 1);
    return spans.length ? `${text}, across ${spans.map(([count, name]) => `${count} ${name}`).join(' and ')}` : text;
}

const inHead = element => Boolean(element.closest('thead'));
const forRow = element => element.localName === 'th' && !inHead(element)
    && (/^row/i.test(element.getAttribute('scope') ?? '') || !element.hasAttribute('scope'));

// The headers of a cell's column or row, the outermost first
function headers(axis, r = row, c = column) {
    const own = grid[r][c];
    const candidates = axis === 'column' ? grid.slice(0, r).map(cells => cells[c]) : grid[r].slice(0, c);
    const found = candidates.filter(element => element && element !== own && (axis === 'column'
        ? inHead(element) || (element.localName === 'th' && !/^row/i.test(element.getAttribute('scope') ?? '') && isHeaderRow(element))
        : forRow(element)));
    return [...new Set(found)].map(words).filter(Boolean).join(', ');
}

// A row of only headers, as in a table with th cells and no thead
function isHeaderRow(element) {
    return element.getAttribute('scope')?.startsWith('col') || Array.from(element.parentElement.cells).every(cell => cell.localName === 'th');
}

function at(saysRow, saysColumn) {
    const element = cell(), text = cellText(element), places = [];
    if (saysRow) places.push(headers('row') || `row ${row + 1}`);
    if (saysColumn) places.push(headers('column') || `column ${column + 1}`);
    return { text: places.length ? `${places.join(', ')}: ${text}` : text, elements: [element] };
}

const edge = says => ({ text: cellText(cell()), elements: [cell()], says });

function move(direction) {
    const from = cell();
    const [down, right] = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[direction];
    let r = row + down, c = column + right;
    // Past the rest of a cell that spans, and gaps in uneven rows
    while (grid[r] && c >= 0 && c < width() && (!grid[r][c] || grid[r][c] === from)) { r += down; c += right; }
    if (!grid[r]?.[c]) return edge({ up: 'First row.', down: 'Last row.', left: 'First column.', right: 'Last column.' }[direction]);
    row = r;
    column = c;
    return at(down !== 0, right !== 0);
}

// The previous or next cell in reading order, on into the next row
function step(delta) {
    const from = cell();
    let r = row, c = column;
    do {
        c += delta;
        if (c < 0 || c >= width()) {
            r += delta;
            c = delta > 0 ? 0 : width() - 1;
        }
        // A cell from the row above was read there
    } while (grid[r] && (!grid[r][c] || grid[r][c] === from || grid[r - 1]?.[c] === grid[r][c] || (c && grid[r][c - 1] === grid[r][c])));
    if (!grid[r]) return edge(delta > 0 ? 'End of table.' : 'Start of table.');
    const newRow = r !== row;
    row = r;
    column = c;
    return at(newRow, true);
}

function readRow() {
    const cells = [...new Set(grid[row].filter(Boolean))];
    const parts = cells.map(element => {
        const header = headers('column', row, grid[row].indexOf(element));
        return header ? `${header}: ${cellText(element)}` : cellText(element);
    });
    return { text: parts.join('; '), elements: cells };
}

function whereAmI() {
    const place = `Row ${row + 1} of ${grid.length}, column ${column + 1} of ${width()}.`;
    const [columnHeader, rowHeader] = [headers('column'), headers('row')];
    return [place, columnHeader && `Column: ${columnHeader}.`, rowHeader && `Row: ${rowHeader}.`].filter(Boolean).join(' ');
}
