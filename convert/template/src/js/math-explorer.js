// Exploring an equation by ear: into its parts, between them and back out, with each part spoken by
// the device's voice, shown as words, and highlighted. Starting pauses reading and says which
// equation it is; Play then reads it. Done or Escape carries on after the equation. Offered by a button while reading is at an equation, and by a
// shortcut at any time. The words and the moves come from MathCAT (math-speech.js).

import { registerAction, announceReaderAction } from './reader-actions.js';
import { equationHere } from './copy-content.js';
import { clearNarrationHighlight, highlightElm, highlightRanges, highlightedElement, lastNarratedElement, readingLine } from './narration-position.js';
import { pageAudio } from './dom-utils.js';
import { canPlay } from './skippability.js';
import { languageOfMath, mathLanguageSupported, mathSpeechAvailable, moveInMath, startExploring, stopExploring } from './math-speech.js';
import { canSpeak, currentSpeechMath, highlightCurrentSpeechPiece, pauseSpeech, playbackControlChanged, playSpeechAfter,
    setPlaybackControl, speakAside, speechAvailable, speechPlaying, stopAside } from './speech-player.js';
import { showShortcutHint } from './keyboard-shortcuts.js';

const BLOCK = 'p, li, dd, dt, td, th, figcaption, caption, blockquote, h1, h2, h3, h4, h5, h6, .webbook-equation, div, main';
// Each button's text starts its accessible name, for voice control
// Their keys can be changed, like the reader's other shortcuts. The keys for the previous and next
// phrase move between parts too.
const MOVES = [
    { id: 'math-out', command: 'ZoomOut', text: 'Out', label: 'Out to the larger part', action: 'Equation: out to the larger part', code: 'ArrowUp' },
    { id: 'math-previous', command: 'MovePrevious', text: 'Previous', label: 'Previous part', action: 'Equation: previous part', code: 'ArrowLeft' },
    { id: 'math-next', command: 'MoveNext', text: 'Next', label: 'Next part', action: 'Equation: next part', code: 'ArrowRight' },
    { id: 'math-in', command: 'ZoomIn', text: 'In', label: 'In to a smaller part', action: 'Equation: in to a smaller part', code: 'ArrowDown' }
];

// A short equation is over before there's time to press the button, so it stays a little longer
const LINGER_MS = 8000;

let openButton = null;
let offered = null;
let lingering;
let panel = null;
let title = null;
let words = null;
// The part's words. The panel shows an answer to Where am I? in their place until the next move or Play.
let partWords = '';
let playButton = null;
// Whether the part's words are being spoken
let speaking = false;
let otherEquations = [];
// The exploration under way: { math, wasReading, elm, returnFocus }
let current = null;

export function initMathExplorer() {
    registerAction({ id: 'explore-equation', label: 'Explore equation', group: 'Narration',
        // M for math: free in the screen readers' and browsers' Alt+Shift letters used here
        defaultKeys: [{ code: 'KeyM', alt: true, shift: true }],
        run: () => explore(), isAvailable: () => !current && Boolean(equationToExplore()) });
    for (const { id, action, code, command } of MOVES) {
        registerAction({ id, label: action, group: 'Narration', defaultKeys: [{ code }], run: () => move(command), isAvailable: focusInPanel });
    }
    document.addEventListener('keydown', closeOnEscape, { capture: true });
    for (const type of ['webbook:speechstatechange', 'webbook:narrationpositionchange', 'webbook:pagechange',
        'webbook:captionmodechange', 'webbook:skippabilitychange']) document.addEventListener(type, update);
    // The page is about to be replaced
    document.addEventListener('webbook:pageplacing', () => close({ resume: false }));
    // Recorded narration started by other controls
    document.addEventListener('play', () => close({ resume: false }), { capture: true });
    window.addEventListener('pagehide', () => close({ resume: false }));
    buildOpenButton();
    update();
}

function explorable(math) {
    if (!mathSpeechAvailable() || !math?.isConnected || !math.textContent.trim() || math.closest('[hidden], [aria-hidden="true"]')) return false;
    const lang = languageOfMath(math);
    return mathLanguageSupported(lang) && canSpeak(lang) && canPlay(math);
}

// The equation reading is at
function equationBeingRead() {
    const spoken = currentSpeechMath().find(explorable);
    if (spoken || speechAvailable()) return spoken ?? null;
    const narrated = lastNarratedElement();
    if (!narrated) return null;
    return [narrated, ...narrated.querySelectorAll('math')].find(element => element.localName === 'math' && explorable(element)) ?? null;
}

// The selected or focused equation, the one being read, or the next one from the top of the window
// (the page's last, below that)
function equationToExplore() {
    const chosen = equationHere(undefined, document.activeElement, null).math;
    if (chosen && explorable(chosen)) return chosen;
    const read = equationBeingRead() ?? (offered && explorable(offered) ? offered : null);
    if (read) return read;
    const all = equations();
    return all.find(math => math.getBoundingClientRect().bottom > readingLine()) ?? all.at(-1) ?? null;
}

// "equation 1.4", from the book's own number for it, or just "equation"
function nameOf(math) {
    const number = math.closest('.webbook-equation')?.querySelector('.webbook-equation-number')?.textContent.trim().replace(/^\((.*)\)$/, '$1');
    return number ? `equation ${number}` : 'equation';
}

function equations() {
    return Array.from(document.querySelectorAll('main math')).filter(explorable);
}

function button(text, label, run) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    if (label && label !== text) element.setAttribute('aria-label', label);
    element.addEventListener('click', run);
    return element;
}

function buildOpenButton() {
    const container = document.getElementById('webbook-escape-container');
    if (!container || openButton?.isConnected) return;
    openButton = button('Explore equation', null, () => explore());
    openButton.id = 'webbook-explore-equation';
    openButton.hidden = true;
    container.append(openButton);
}

function update() {
    // Play, from the toolbar or a media key, goes back to reading
    if (current && speechPlaying()) close({ resume: false });
    if (!openButton) return;
    offer(equationBeingRead());
    openButton.hidden = Boolean(current) || !offered;
    if (!openButton.hidden) showShortcutHint(openButton, 'explore-equation');
}

function offer(math) {
    if (math) {
        clearTimeout(lingering);
        lingering = null;
        offered = math;
    } else if (offered && !offered.isConnected) {
        offered = null;
    } else if (offered && !lingering) {
        lingering = setTimeout(() => {
            lingering = null;
            offered = null;
            update();
        }, LINGER_MS);
    }
}

function buildPanel() {
    if (panel) return;
    panel = document.createElement('section');
    panel.id = 'webbook-math-explorer';
    panel.className = 'webbook';
    panel.dataset.webbookReader = '';
    panel.hidden = true;
    title = document.createElement('h2');
    title.id = 'webbook-math-explorer-title';
    words = document.createElement('p');
    words.className = 'webbook-math-explorer-words';
    playButton = button('Play', 'Play this part', () => togglePart());
    const moves = document.createElement('div');
    moves.className = 'webbook-math-explorer-moves';
    moves.setAttribute('role', 'group');
    moves.setAttribute('aria-label', 'Move in the equation');
    moves.append(playButton, ...MOVES.map(({ command, text, label }) => button(text, label, () => move(command))),
        button('Where am I?', null, () => whereInEquation()));
    const others = document.createElement('div');
    others.className = 'webbook-math-explorer-moves';
    otherEquations = [button('Previous equation', null, () => exploreAnother(-1)), button('Next equation', null, () => exploreAnother(1))];
    others.append(...otherEquations, button('Done', null, () => close()));
    panel.setAttribute('aria-labelledby', title.id);
    panel.append(title, words, moves, others);
    document.body.append(panel);
}

// Focus on the page itself keeps its own keys: the arrows scroll it. Safari leaves focus on the
// body when a button is clicked.
function focusInPanel() {
    return Boolean(current && panel && !panel.hidden && (panel.contains(document.activeElement) || document.activeElement === document.body));
}

function closeOnEscape(event) {
    if (event.key !== 'Escape' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    if (!focusInPanel()) return;
    event.preventDefault();
    event.stopPropagation();
    close();
}

async function explore(math = equationToExplore()) {
    if (!math) return;
    const audio = pageAudio();
    const playing = Boolean(audio && !audio.paused && !audio.ended);
    // Moving on to another equation keeps what the first one started from
    const started = current ?? { wasReading: speechPlaying() || playing, elm: highlightedElement(), returnFocus: document.activeElement };
    if (playing) audio.pause();
    // Set first: pausing makes the reader look at its buttons again
    const exploration = current = { ...started, math };
    pauseSpeech();
    stopPart();
    setPlaybackControl({ playing: () => speaking, toggle: togglePart, whereAmI: whereInEquation,
        step: delta => move(delta < 0 ? 'MovePrevious' : 'MoveNext') });
    let text;
    try {
        text = await startExploring(math);
    } catch (error) {
        if (current !== exploration) return;
        console.warn('Could not explore this equation.', error);
        close({ resume: false });
        announceReaderAction('This equation can’t be explored.');
        return;
    }
    // Closed or moved on while the engine loaded
    if (current !== exploration) {
        if (!current) stopExploring();
        return;
    }
    buildPanel();
    const opening = panel.hidden;
    panel.hidden = false;
    const all = equations(), index = all.indexOf(math);
    otherEquations[0].disabled = index <= 0;
    otherEquations[1].disabled = index >= all.length - 1;
    update();
    title.textContent = `Explore ${nameOf(math)}`;
    show(text, [math]);
    speakAside(title.textContent, languageOfMath(math));
    if (opening || document.activeElement === document.body || document.activeElement?.disabled) {
        playButton.focus({ preventScroll: true });
    }
}

function exploreAnother(delta) {
    const all = equations();
    const next = all[all.indexOf(current?.math) + delta];
    if (next) explore(next);
}

function move(command) {
    if (!current || !panel || panel.hidden) return; // Hidden while the engine loads
    let result;
    try { result = moveInMath(command); }
    catch (error) {
        console.warn('Could not move in this equation.', error);
        return;
    }
    show(result.text, result.elements);
    playPart();
}

// The answer for the equation, in place of the reader's own for the page
function whereInEquation() {
    if (!current || !panel || panel.hidden) return;
    let answer;
    try { answer = moveInMath('WhereAmI').text; }
    catch (error) {
        console.warn('Could not say where this is in the equation.', error);
        return;
    }
    say(answer);
}

function playPart() {
    say(partWords);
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
    speaking = true;
    speakAside(text, languageOfMath(current.math), () => {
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
    else if (current && panel && !panel.hidden) playPart();
}

function showPlaying() {
    if (playButton) {
        playButton.textContent = speaking ? 'Pause' : 'Play';
        playButton.setAttribute('aria-label', speaking ? 'Pause' : 'Play this part');
    }
    playbackControlChanged();
}

function show(text, elements) {
    partWords = text;
    setWords(text);
    const ranges = elements.map(element => {
        const range = document.createRange();
        range.selectNode(element);
        return range;
    });
    // A long equation scrolls sideways in its own box
    elements[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    highlightRanges(ranges, current.math.closest(BLOCK) ?? current.math);
    markParts(elements);
    // Above the panel, which covers the bottom of the page
    const bottom = Math.max(...elements.map(element => element.getBoundingClientRect().bottom));
    const overlap = bottom + 16 - panel.getBoundingClientRect().top;
    if (overlap > 0) window.scrollBy(0, overlap);
}

// An outline too: a highlight colors only letters and signs, not a fraction's line or a root
function markParts(elements) {
    document.querySelectorAll('[data-webbook-math-part]').forEach(element => element.removeAttribute('data-webbook-math-part'));
    // Several, side by side, would each get a box of their own
    if (elements.length === 1) elements[0].setAttribute('data-webbook-math-part', '');
}

function close({ resume = true } = {}) {
    if (!current) return;
    const { math, wasReading, elm, returnFocus } = current;
    current = null;
    stopPart();
    setPlaybackControl(null);
    stopExploring();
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
        if (speechAvailable()) playSpeechAfter(math);
        else pageAudio()?.play().catch(() => {});
    }
    update();
    if (!hadFocus) return;
    const target = returnFocus?.isConnected && returnFocus !== document.body && returnFocus.offsetParent ? returnFocus : null;
    if (target) target.focus({ preventScroll: true });
    else {
        if (!math.hasAttribute('tabindex')) math.setAttribute('tabindex', '-1');
        math.focus({ preventScroll: true });
    }
}
