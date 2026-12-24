// The panel for exploring an equation (math-explorer.js) or a table (table-explorer.js) by ear: into
// or across its parts, with each one spoken by the device's voice, shown as words, and highlighted.
// Starting pauses reading, recorded or not, and says what's being explored; Play then reads the part.
// Done or Escape carries on after it. Each kind is offered by a button while reading is at one, and
// by a shortcut at any time. Without a voice for the language, the panel shows the words only.
//
// While it's open, the reader's Play or pause, previous and next phrase and Where am I? work on it
// (setPlaybackControl in speech-player.js).

import { registerAction, announceReaderAction } from './reader-actions.js';
import { clearNarrationHighlight, highlightElm, highlightRanges, highlightedElement, readingLine } from './narration-position.js';
import { pageAudio } from './dom-utils.js';
import { canSpeak, highlightCurrentSpeechPiece, pauseSpeech, playbackControlChanged, playSpeechAfter, setPlaybackControl,
    speakAside, speechAvailable, speechPlaying, stopAside } from './speech-player.js';
import { playNarrationAfter } from './player.js';
import { showShortcutHint } from './keyboard-shortcuts.js';

const BLOCK = 'p, li, dd, dt, td, th, figcaption, caption, blockquote, h1, h2, h3, h4, h5, h6, .webbook-equation, div, main';
// The same four for every kind, so a changed key is changed for all of them
const ARROWS = [
    ['up', 'ArrowUp', 'Explorer: up a row, or out to the larger part of an equation'],
    ['left', 'ArrowLeft', 'Explorer: previous cell in the row, or part of an equation'],
    ['right', 'ArrowRight', 'Explorer: next cell in the row, or part of an equation'],
    ['down', 'ArrowDown', 'Explorer: down a row, or in to a smaller part of an equation']
];
// A short equation is over before there's time to press the button, so it stays a little longer
const LINGER_MS = 8000;

const kinds = [];
let panel = null, title = null, words = null, playButton = null, moves = null, others = null;
let shownKind = null;
// The part's words. The panel shows an answer to Where am I? in their place until the next move or Play.
let partWords = '';
// Whether words are being spoken
let speaking = false;
// The exploration under way: { kind, target, wasReading, elm, returnFocus, parent }. parent is the
// table whose cell holds the equation being explored, to go back to.
let current = null;

// kind: {
//   id, name ('equation'), key (a default shortcut's letter),
//   all(): what there is on the page, in order; explorable(target)
//   beingRead(): the one reading is at, or null; chosen(): the selected or focused one, or null
//   within(target): what's explorable inside another kind's part, or [] (optional)
//   language(target)
//   open(target): { title, says (the title unless given), text, elements }, may be a promise
//   move(direction), step(delta): { text, elements, says (text unless given) }
//   whereAmI(): text; whereButton: whether the panel has a button for it, besides the toolbar's
//   close(target)
//   buttons: [{ text, label, run: () => result, or direction }]
// }
export function registerExplorer(kind) {
    if (!kinds.length) initExplorer();
    kinds.push(kind);
    kind.offered = null;
    kind.lingering = null;
    registerAction({ id: `explore-${kind.id}`, label: `Explore ${kind.name}`, group: 'Narration',
        defaultKeys: [{ code: kind.key, alt: true, shift: true }],
        run: () => explore(kind), isAvailable: () => current ? inPart(kind).length > 0 : Boolean(targetFor(kind)) });
    buildOpenButton(kind);
    update();
}

function initExplorer() {
    for (const [direction, code, label] of ARROWS) {
        registerAction({ id: `explorer-${direction}`, label, group: 'Narration', defaultKeys: [{ code }],
            run: () => act(() => current.kind.move(direction)), isAvailable: keysAreForPanel });
    }
    document.addEventListener('keydown', closeOnEscape, { capture: true });
    for (const type of ['webbook:speechstatechange', 'webbook:narrationpositionchange', 'webbook:pagechange',
        'webbook:captionmodechange', 'webbook:skippabilitychange']) document.addEventListener(type, update);
    // The page is about to be replaced
    document.addEventListener('webbook:pageplacing', () => closeAll({ resume: false }));
    // Recorded narration started by other controls
    document.addEventListener('play', () => closeAll({ resume: false }), { capture: true });
    window.addEventListener('pagehide', () => closeAll({ resume: false }));
}

// The selected or focused one, the one being read, or the next from the top of the window (the
// page's last, below that)
function targetFor(kind) {
    const chosen = kind.chosen();
    if (chosen && kind.explorable(chosen)) return chosen;
    const read = kind.beingRead() ?? (kind.offered && kind.explorable(kind.offered) ? kind.offered : null);
    if (read) return read;
    const all = kind.all();
    return all.find(target => target.getBoundingClientRect().bottom > readingLine()) ?? all.at(-1) ?? null;
}

// What a kind has inside the part another kind is at: the equations in a table's cell
function inPart(kind) {
    if (!current || current.kind === kind || current.parent) return [];
    return current.kind.parts?.().flatMap(part => kind.within?.(part) ?? []) ?? [];
}

function button(text, label, run) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    // The text starts the name, for voice control
    if (label && label !== text) element.setAttribute('aria-label', label);
    element.addEventListener('click', run);
    return element;
}

function buildOpenButton(kind) {
    const container = document.getElementById('webbook-escape-container');
    if (!container) return;
    kind.openButton = button(`Explore ${kind.name}`, null, () => explore(kind));
    kind.openButton.id = `webbook-explore-${kind.id}`;
    kind.openButton.className = 'webbook-explore';
    kind.openButton.hidden = true;
    container.append(kind.openButton);
}

function update() {
    // Reading started by other controls
    if (current && speechPlaying()) closeAll({ resume: false });
    for (const kind of kinds) {
        offer(kind, kind.beingRead());
        if (!kind.openButton) continue;
        kind.openButton.hidden = Boolean(current) || !kind.offered;
        if (!kind.openButton.hidden) showShortcutHint(kind.openButton, `explore-${kind.id}`);
    }
}

function offer(kind, target) {
    if (target) {
        clearTimeout(kind.lingering);
        kind.lingering = null;
        kind.offered = target;
    } else if (kind.offered && !kind.offered.isConnected) {
        kind.offered = null;
    } else if (kind.offered && !kind.lingering) {
        kind.lingering = setTimeout(() => {
            kind.lingering = null;
            kind.offered = null;
            update();
        }, LINGER_MS);
    }
}

function buildPanel() {
    if (panel) return;
    panel = document.createElement('section');
    panel.id = 'webbook-explorer';
    panel.className = 'webbook';
    panel.dataset.webbookReader = '';
    panel.hidden = true;
    title = document.createElement('h2');
    title.id = 'webbook-explorer-title';
    words = document.createElement('p');
    words.className = 'webbook-explorer-words';
    playButton = button('Play', 'Play this part', () => togglePart());
    moves = document.createElement('div');
    moves.className = 'webbook-explorer-moves';
    moves.setAttribute('role', 'group');
    others = document.createElement('div');
    others.className = 'webbook-explorer-moves';
    panel.setAttribute('aria-labelledby', title.id);
    panel.append(title, words, moves, others);
    document.body.append(panel);
}

function showButtons() {
    const { kind, target, parent } = current;
    if (shownKind !== kind) {
        shownKind = kind;
        moves.setAttribute('aria-label', `Move in the ${kind.name}`);
        moves.replaceChildren(playButton, ...kind.buttons.map(({ text, label, direction, run }) =>
            button(text, label, () => act(() => direction ? current.kind.move(direction) : run()))));
        if (kind.whereButton) moves.append(button('Where am I?', null, () => whereInTarget()));
    }
    playButton.hidden = !canSpeak(kind.language(target));
    const all = siblings(), index = all.indexOf(target);
    const [previous, next] = [-1, 1].map(delta => {
        const other = button(`${delta < 0 ? 'Previous' : 'Next'} ${kind.name}`, null, () => {
            const list = siblings(), to = list[list.indexOf(current?.target) + delta];
            if (to) explore(kind, to);
        });
        other.disabled = !all[index + delta];
        other.dataset.delta = delta;
        return other;
    });
    const focused = others.contains(document.activeElement) ? document.activeElement.dataset.delta : null;
    others.replaceChildren(previous, next, button(parent ? `Back to ${parent.kind.name}` : 'Done', null, () => close()));
    if (focused) [previous, next].find(other => other.dataset.delta === focused && !other.disabled)?.focus({ preventScroll: true });
}

function siblings() {
    if (!current) return [];
    return current.parent ? current.parent.kind.parts().flatMap(part => current.kind.within(part)) : current.kind.all();
}

// Shown only where there's something in the part to explore
function showInnerButtons() {
    moves.querySelectorAll('[data-webbook-inner]').forEach(element => element.remove());
    for (const kind of kinds) {
        if (!inPart(kind).length) continue;
        const inner = button(`Explore ${kind.name}`, null, () => explore(kind));
        inner.dataset.webbookInner = '';
        moves.append(inner);
    }
}

// Focus in the page's own text, or a field or slider, keeps its own keys: the arrows scroll or change
// it. Anywhere else (the panel, a toolbar button, or the body, where Safari leaves focus when a
// button is clicked) they're the panel's.
function keysAreForPanel() {
    return ready() && !document.activeElement?.closest('main, input, select, textarea');
}

// Hidden while an engine loads
function ready() {
    return Boolean(current && panel && !panel.hidden);
}

function closeOnEscape(event) {
    if (event.key !== 'Escape' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    if (!keysAreForPanel()) return;
    event.preventDefault();
    event.stopPropagation();
    close();
}

async function explore(kind, target) {
    const inner = current && current.kind !== kind;
    target ??= inner ? inPart(kind)[0] : targetFor(kind);
    if (!target) return;
    const audio = pageAudio();
    const playing = Boolean(audio && !audio.paused && !audio.ended);
    // Moving on to another keeps what the first one started from
    const started = inner ? { wasReading: false, elm: null, returnFocus: null, parent: current }
        : current ?? { wasReading: speechPlaying() || playing, elm: highlightedElement(), returnFocus: document.activeElement, parent: null };
    if (playing) audio.pause();
    // Set first: pausing makes the reader look at its buttons again
    const exploration = current = { ...started, kind, target };
    pauseSpeech();
    stopPart();
    setPlaybackControl({ playing: () => speaking, toggle: togglePart, whereAmI: whereInTarget,
        step: delta => act(() => current.kind.step(delta)) });
    let opened;
    try {
        opened = await kind.open(target);
    } catch (error) {
        if (current !== exploration) return;
        console.warn(`Could not explore this ${kind.name}.`, error);
        close({ resume: false });
        announceReaderAction(`This ${kind.name} can’t be explored.`);
        return;
    }
    // Closed or moved on while it loaded
    if (current !== exploration) {
        if (current?.kind !== kind) kind.close(target);
        return;
    }
    buildPanel();
    const opening = panel.hidden;
    panel.hidden = false;
    showButtons();
    update();
    title.textContent = opened.title;
    show(opened);
    speakAside(opened.says ?? opened.title, kind.language(target));
    if (opening || inner || !panel.contains(document.activeElement)) focusFirst();
}

function focusFirst() {
    panel.querySelector('button:not([hidden], :disabled)')?.focus({ preventScroll: true });
}

function act(run) {
    if (!ready()) return;
    let result;
    try { result = run(); }
    catch (error) {
        console.warn(`Could not move in this ${current.kind.name}.`, error);
        return;
    }
    if (!result) return;
    show(result);
    say(result.says ?? result.text);
}

// The answer for what's explored, in place of the reader's own for the page
function whereInTarget() {
    if (!ready()) return;
    try { say(current.kind.whereAmI()); }
    catch (error) { console.warn(`Could not say where this is in the ${current.kind.name}.`, error); }
}

function setWords(text) {
    words.textContent = text;
    words.scrollTop = 0;
    // Reachable by keyboard when it's long enough to scroll
    if (words.scrollHeight > words.clientHeight) words.tabIndex = 0;
    else words.removeAttribute('tabindex');
}

function say(text) {
    setWords(text);
    speaking = speakAside(text, current.kind.language(current.target), () => {
        speaking = false;
        showPlaying();
    });
    showPlaying();
}

function stopPart() {
    stopAside();
    speaking = false;
    showPlaying();
}

// Play says the part from its start: voices don't reliably pause and carry on in the middle
function togglePart() {
    if (speaking) stopPart();
    else if (ready()) say(partWords);
}

function showPlaying() {
    if (playButton) {
        playButton.textContent = speaking ? 'Pause' : 'Play';
        playButton.setAttribute('aria-label', speaking ? 'Pause' : 'Play this part');
    }
    playbackControlChanged();
}

function show({ text, elements }) {
    partWords = text;
    setWords(text);
    showInnerButtons();
    const ranges = elements.map(element => {
        const range = document.createRange();
        range.selectNode(element);
        return range;
    });
    // A wide equation or table scrolls sideways in its own box
    elements[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    highlightRanges(ranges, elements[0].closest(BLOCK) ?? elements[0]);
    markParts(elements);
    // Above the panel, which covers the bottom of the page
    const bottom = Math.max(...elements.map(element => element.getBoundingClientRect().bottom));
    const overlap = bottom + 16 - panel.getBoundingClientRect().top;
    if (overlap > 0) window.scrollBy(0, overlap);
}

// An outline too: a highlight colors only letters and signs, not a fraction's line or an empty cell
function markParts(elements) {
    document.querySelectorAll('[data-webbook-explored]').forEach(element => element.removeAttribute('data-webbook-explored'));
    // Several, side by side, would each get a box of their own
    if (elements.length === 1) elements[0].setAttribute('data-webbook-explored', '');
}

function closeAll(options) {
    if (!current) return;
    if (current.parent) {
        const { kind, target, parent } = current;
        kind.close(target);
        current = parent;
    }
    close(options);
}

function close({ resume = true } = {}) {
    if (!current) return;
    const { kind, target, wasReading, elm, returnFocus, parent } = current;
    if (parent) {
        // From a cell's equation back to the cell
        stopPart();
        kind.close(target);
        current = parent;
        title.textContent = parent.title ?? parent.kind.titleOf(parent.target);
        showButtons();
        show(parent.kind.here());
        focusFirst();
        return;
    }
    current = null;
    stopPart();
    setPlaybackControl(null);
    kind.close(target);
    markParts([]);
    const hadFocus = panel?.contains(document.activeElement);
    if (panel) panel.hidden = true;
    if (!speechPlaying()) {
        // Back to the phrase reading paused at, if there is one
        if (!elm?.isConnected) clearNarrationHighlight();
        else if (speechAvailable()) highlightCurrentSpeechPiece();
        else highlightElm(elm, 'none');
    }
    if (resume && wasReading) {
        if (speechAvailable()) playSpeechAfter(target);
        else playNarrationAfter(target);
    }
    update();
    if (!hadFocus) return;
    const back = returnFocus?.isConnected && returnFocus !== document.body && returnFocus.offsetParent ? returnFocus : null;
    if (back) back.focus({ preventScroll: true });
    else {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
    }
}
