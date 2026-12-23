import { requestAutoplayForForwardSpineLink } from './autoplay.js';
import { clearNarrationHighlight, highlightRanges, rangeBounds, readingLine, keepPlaceInView } from './narration-position.js';
import { readingEnd } from './reading-axis.js';
import { announceReaderAction } from './reader-actions.js';
import { canPlay } from './skippability.js';
import { collectSpeechPieces, speechPageLanguage } from './speech-text.js';
import { mathText, prepareMathSpeech } from './math-speech.js';
import { SilentUtterance, pacingUnit, silentPacingOn } from './silent-pacing.js';
import { playSpeechStructureSounds } from './structure-sounds.js';
import { isContentsPage } from './dom-utils.js';

export const SPEECH_PAGE_MARKER = 'meta[name="webbook-narration"][content="none"]';

const START_TIMEOUT_MS = 8000;
const FINISH_MARGIN_MS = 10000;
const SLOW_CHARACTER_MS = 250;
const LIST_ITEM_PAUSE_MS = 450;

let engine, onChange;
let page = null;
let utterance = null;
let speechTimer;
// Safari finishes a cancel after cancel() returns, and sends its end event to the utterance spoken
// right after it, as if that had finished too: a phrase step then skipped a phrase. So after a
// cancel, the next utterance starts once the engine has settled.
const AFTER_CANCEL_MS = 60;
let pendingSpeak;
let canceledAt = -Infinity;
let transition = null;
let scrollFrame = 0;
// What's highlighted of the current phrase: all of it, or its words or an equation (see showPart)
let shown = null;
// Most voices say which word they're at. Until one has, a phrase is highlighted whole.
let wordsReported = false;
// Voices can arrive a moment after the page does. Until then, or this long, there may yet be one.
const VOICES_TIMEOUT_MS = 1500;
let voicesSettled = false;
let toldNoVoice = false;

export function isMacFirefox() {
    const userAgent = window.navigator.userAgent;
    return /\bMacintosh\b/.test(userAgent) && /\bFirefox\//.test(userAgent);
}

export function initSpeechPlayer(onStateChange) {
    onChange = onStateChange;
    // Firefox on macOS can pop or stall during speech (Mozilla bugs 2057741 and 2081197). There, and
    // without speech at all, pages are paced silently.
    if (!isMacFirefox() && typeof window.SpeechSynthesisUtterance === 'function' && window.speechSynthesis) {
        engine = window.speechSynthesis;
        engine.addEventListener('voiceschanged', () => refreshPage());
        setTimeout(() => {
            voicesSettled = true;
            if (page && !engine.getVoices().length) refreshPage();
        }, VOICES_TIMEOUT_MS);
    }
    document.addEventListener('webbook:pacingchange', () => refreshPage());
    document.addEventListener('webbook:layoutchange', () => refreshPage());
    document.addEventListener('webbook:skippabilitychange', () => refreshPage());
    document.addEventListener('webbook:captionmodechange', () => refreshPage());
    document.addEventListener('pointerdown', rememberPointer, { capture: true });
    window.addEventListener('scroll', () => {
        if (!speechAvailable() || page.current || scrollFrame) return;
        scrollFrame = window.requestAnimationFrame(() => {
            scrollFrame = 0;
            if (speechAvailable() && !page.current) onChange();
        });
    }, { passive: true });
    window.addEventListener('pagehide', () => {
        if (!page) return;
        page.autoplay = false;
        page.leaving = false;
        pauseSpeech();
    });
}

export function startSpeechPage(autoplay) {
    const main = document.querySelector('main');
    if (!main || !document.head.querySelector(SPEECH_PAGE_MARKER)) return;
    page = {
        main, autoplay, leaving: false, hash: window.location.hash, pointer: null,
        language: speechPageLanguage(main), pieces: [], current: null, lastSpokenElement: null
    };
    refreshPage();
    if (main.querySelector('math')) {
        const arriving = page;
        const refresh = () => { if (page === arriving) refreshPage(); };
        // Refreshed after a failure too: equations are then said by name
        prepareMathSpeech(main).then(refresh, error => {
            console.warn('Speech for equations is unavailable.', error);
            refresh();
        });
    }
}

export function stopSpeechForNavigation() {
    if (!page) return;
    page.leaving = true;
    page.autoplay = false;
    pauseSpeech();
}

export function resetSpeechPage() {
    if (!page) return;
    stopSpeechForNavigation();
    page = null;
}

function primaryLanguage(lang) {
    return lang?.toLowerCase().split('-')[0];
}

function localVoiceFor(voices, lang) {
    const primary = primaryLanguage(lang);
    if (!primary) return null;
    const matches = voices.filter(voice => voice.localService === true && primaryLanguage(voice.lang) === primary);
    return matches.find(voice => voice.default) ?? matches[0] ?? null;
}

function refreshPage() {
    if (!page || page.leaving) return;
    const voices = engine?.getVoices() ?? [];
    const pageVoice = localVoiceFor(voices, page.language);
    const silent = silentPacingOn() || (!pageVoice && (!engine || voicesSettled || voices.length > 0));
    const hasPageVoice = silent || pageVoice;
    // The pieces and what plays them both change
    const switching = silent !== page.silent || (silent && page.unit !== pacingUnit());
    const resume = switching && speechPlaying();
    if (resume) pauseSpeech();
    page.silent = silent;
    page.unit = pacingUnit();
    const captionMode = page.main.getAttribute('aria-hidden') === 'true';
    const previous = page.current;
    const collected = hasPageVoice && !captionMode ? collectSpeechPieces(page.main, canPlay, silent ? silentMathText : mathText, silent ? page.unit : 'phrase') : [];
    const voicesByLanguage = new Map();
    page.pieces = silent ? collected : collected.filter(piece => {
        if (!voicesByLanguage.has(piece.lang)) voicesByLanguage.set(piece.lang, localVoiceFor(voices, piece.lang));
        return voicesByLanguage.get(piece.lang) !== null;
    });
    if (previous) {
        const start = previous.ranges[0];
        const replacement = page.pieces.find(piece => piece.text === previous.text && piece.lang === previous.lang
            && piece.ranges.length === previous.ranges.length
            && piece.ranges.every((range, i) => sameRange(range, previous.ranges[i])));
        if (replacement) {
            page.current = replacement;
            if (resume && !captionMode) speakPiece(replacement);
        } else {
            const wasSpeaking = speechPlaying();
            pauseSpeech();
            clearNarrationHighlight();
            page.current = captionMode ? previous : pieceAtPoint(start.startContainer, start.startOffset);
            if ((wasSpeaking || resume) && page.current && !captionMode) speakPiece(page.current);
        }
    }

    for (const { element } of page.pieces) {
        if (!element.matches('a[href], button, input, select, textarea, [tabindex]')) element.setAttribute('tabindex', '-1');
    }
    onChange();
    if (page.autoplay && (captionMode || voices.length || silent)) {
        const arriving = page;
        // In-place navigation places the reader after initializing the page's player.
        queueMicrotask(() => {
            if (page !== arriving || !page.autoplay || page.leaving) return;
            page.autoplay = false;
            if (page.pieces.length) speakPiece(page.pieces[0]);
            else if (hasPageVoice && !captionMode) finishPage();
        });
    }
}

function sameRange(first, second) {
    return first.startContainer === second.startContainer && first.startOffset === second.startOffset
        && first.endContainer === second.endContainer && first.endOffset === second.endOffset;
}

export function speechAvailable() {
    return Boolean(page?.pieces.length);
}

export function speechPlaying() {
    return utterance !== null || transition !== null;
}

export function pauseSpeech() {
    if (!speechPlaying()) return false;
    if (transition) {
        if (transition.advanceOnPause) page.current = followingPiece() ?? page.current;
        clearTransition();
    } else {
        // A canceled utterance can still deliver end and error events.
        clearUtterance({ cancel: true });
    }
    onChange();
    return true;
}

export function playSpeech() {
    if (!speechAvailable() || page.leaving || speechPlaying()) return false;
    return speakPiece(page.current ?? defaultPiece());
}

export function setSpeechHash(hash) {
    if (!page || page.leaving || speechPlaying()) return;
    if (page.hash === hash) return;
    page.hash = hash;
    page.current = null;
    clearNarrationHighlight();
    onChange();
}

function pieceAtPoint(node, offset = 0) {
    if (!node || !page.main.contains(node)) return null;
    return page.pieces.find(piece => piece.ranges.some(range => {
        if (node === range.endContainer && offset === range.endOffset) return false;
        return range.comparePoint(node, offset) <= 0;
    })) ?? null;
}

function defaultPiece() {
    let anchor;
    try { anchor = document.getElementById(decodeURIComponent(page.hash.slice(1))); } catch {}
    const line = readingLine();
    return pieceAtPoint(anchor)
        ?? page.pieces.find(piece => {
            const rect = rangeBounds(piece.ranges);
            return rect && readingEnd(rect) > line;
        })
        ?? page.pieces[0];
}

function rememberPointer(event) {
    if (!speechAvailable() || !page.main.contains(event.target) || event.button !== 0) return;
    const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY);
    const range = caret ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const node = caret?.offsetNode ?? range?.startContainer;
    page.pointer = {
        target: event.target,
        node: node && event.target.contains(node) ? node : event.target,
        offset: node && event.target.contains(node) ? (caret?.offset ?? range.startOffset) : 0
    };
}

// Starting from a place the reader chose in the text (player.js): the piece holding it, or the first
// piece after it
export function playSpeechAt(node, offset = 0) {
    if (!speechAvailable() || page.leaving || speechPlaying()) return false;
    const piece = pieceAtPoint(node, offset);
    return piece ? speakPiece(piece) : false;
}

// A piece's own element, which takes focus (tabindex -1) so a screen reader's cursor brings it along
export function isSpeechPiece(element) {
    return Boolean(page?.pieces.some(piece => piece.element === element));
}

export function playSpeechFromHere() {
    if (!speechAvailable() || page.leaving) return false;
    const focused = document.activeElement;
    const selection = window.getSelection?.();
    const selected = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
    const pointer = page.pointer;
    const point = pointer && (!page.main.contains(focused) || focused === pointer.target || focused.contains(pointer.target))
        ? pieceAtPoint(pointer.node, pointer.offset) : null;
    const piece = pieceAtPoint(selected?.startContainer, selected?.startOffset)
        ?? point ?? pieceAtPoint(focused) ?? defaultPiece();
    return speakPiece(piece);
}

function steppedPiece(delta) {
    if (!speechAvailable() || page.leaving) return null;
    const index = page.pieces.indexOf(page.current ?? defaultPiece());
    return page.pieces[index + delta] ?? null;
}

export function canStepSpeech(delta) {
    return Boolean(steppedPiece(delta));
}

export function stepSpeech(delta) {
    const piece = steppedPiece(delta);
    if (!piece) return false;
    if (speechPlaying()) return speakPiece(piece, { structureSounds: false });
    page.current = piece;
    highlightCurrentSpeechPiece();
    onChange();
    return true;
}

export function highlightCurrentSpeechPiece() {
    const piece = page?.current;
    if (piece) highlightRanges(shown?.piece === piece ? shown.ranges : piece.ranges, piece.element);
}

// offset: where the voice is in the phrase's text
function showPart(piece, offset) {
    let ranges = piece.ranges;
    if (piece.parts && (wordsReported || page.silent)) ranges = (piece.parts.findLast(part => part.start <= offset) ?? piece.parts[0]).ranges;
    // Reading on after an equation: not the equation again
    else if (piece.parts && offset) ranges = piece.parts.filter(part => part.start >= offset - 1).flatMap(part => part.ranges);
    if (!ranges.length) ranges = piece.ranges;
    if (shown?.piece === piece && shown.ranges === ranges) return;
    shown = { piece, ranges };
    highlightRanges(ranges, piece.element);
}

// The equations in the phrase being read, or where reading paused
export function currentSpeechMath() {
    return page?.current?.maths?.map(({ math }) => math) ?? [];
}

export function currentSpeechElement() {
    return page?.current?.element ?? null;
}

// Reading on from just after a table, or an equation, in the middle of a sentence or not
export function playSpeechAfter(target) {
    if (!speechAvailable() || page.leaving) return false;
    const math = target;
    const piece = page.pieces.findLast(piece => piece.maths?.some(entry => entry.math === math));
    if (!piece) {
        // The last phrase in it or before it, and on from there
        const before = page.pieces.findLast(({ ranges: [range] }) => target.contains(range.startContainer)
            || range.comparePoint(target, 0) === 1);
        if (!before) return speakPiece(page.pieces[0]);
        page.current = before;
        page.lastSpokenElement = before.element;
        continueAfterPhrase();
        return true;
    }
    const rest = piece.text.slice(piece.maths.find(entry => entry.math === math).end).replace(/^[\s\p{P}]+/u, '');
    if (rest) return speakPiece(piece, { structureSounds: false, text: rest });
    page.current = piece;
    page.lastSpokenElement = piece.element;
    continueAfterPhrase();
    return true;
}

export function canSpeak(lang) {
    return Boolean(!silentPacingOn() && engine && localVoiceFor(engine.getVoices(), lang));
}

// Something said on request, apart from reading the page (explorer.js). Reading is paused first.
let aside = null;
export function speakAside(text, lang, onEnd) {
    stopAside();
    if (!canSpeak(lang) || !text) return false;
    const voice = localVoiceFor(engine.getVoices(), lang);
    const next = aside = new window.SpeechSynthesisUtterance(text);
    next.lang = lang;
    next.voice = voice;
    next.rate = speechRate();
    next.onend = next.onerror = () => {
        if (aside !== next) return;
        aside = null;
        onEnd?.();
    };
    pendingSpeak = setTimeout(() => {
        if (aside === next) engine.speak(next);
    }, Math.max(0, canceledAt + AFTER_CANCEL_MS - performance.now()));
    return true;
}

export function stopAside() {
    if (!aside) return;
    aside = null;
    clearTimeout(pendingSpeak);
    engine.cancel();
    canceledAt = performance.now();
}

// While an equation or a table is explored, Play and Pause (toolbar, shortcut, media keys), the previous and
// next phrase and Where am I? work on it rather than the page:
// { playing(), toggle(), step(delta), whereAmI() }, or null
let control = null;
export function playbackControl() {
    return control;
}

export function setPlaybackControl(next) {
    control = next;
    playbackControlChanged();
}

export function playbackControlChanged() {
    document.dispatchEvent(new CustomEvent('webbook:playbackcontrolchange'));
}

function speechRate() {
    let rate = 100;
    try { rate = Number(localStorage.getItem('webbook-rate')) || 100; } catch {}
    return Math.max(50, Math.min(200, rate)) / 100;
}

function speakPiece(piece, { structureSounds = true, text = piece.text } = {}) {
    const { silent } = page;
    const voice = silent ? null : localVoiceFor(engine.getVoices(), piece.lang);
    if (!voice && !silent) {
        pauseSpeech();
        refreshPage();
        announceReaderAction('A local voice for this text is unavailable.');
        return false;
    }
    stopAside();
    page.current = piece;
    page.autoplay = false;
    clearTransition();
    // Interrupt our current phrase when seeking. Idle starts can go straight to speak().
    if (utterance) clearUtterance({ cancel: true });
    if (silent) sayWhySilent();
    const cue = structureSounds && !silent && playSpeechStructureSounds(page.lastSpokenElement, piece.element);
    if (cue) {
        waitForTransition(() => speakPiece(page.current, { structureSounds: false }), cue);
        highlightCurrentSpeechPiece();
        onChange();
        return true;
    }
    try {
        const next = silent ? new SilentUtterance(text) : new window.SpeechSynthesisUtterance(text);
        next.lang = piece.lang;
        if (!silent) next.voice = voice;
        next.rate = speechRate();
        next.onstart = () => watchCompletion(next, 0);
        let lastBoundary = 0;
        const offset = piece.text.length - text.length;
        next.onboundary = e => {
            if (utterance === next) {
                if (!silent) wordsReported = true;
                showPart(piece, offset + e.charIndex);
            }
            if (e.charIndex > lastBoundary) {
                lastBoundary = e.charIndex;
                watchCompletion(next, lastBoundary);
            }
        };
        next.onend = () => {
            if (utterance !== next) return;
            clearUtterance();
            continueAfterPhrase();
        };
        next.onerror = () => {
            if (utterance === next) speechFailed();
        };
        next.onprogress = done => {
            if (utterance === next) keepPlaceInView(piece.ranges, done);
        };
        utterance = next;
        page.lastSpokenElement = piece.element;
        shown = null;
        showPart(piece, offset);
        onChange();
        if (silent) {
            next.start((piece.parts ?? []).map(part => part.start - offset).filter(start => start > 0));
            return true;
        }
        watchUtterance(next, START_TIMEOUT_MS);
        const wait = canceledAt + AFTER_CANCEL_MS - performance.now();
        if (wait > 0) {
            pendingSpeak = setTimeout(() => {
                if (utterance !== next) return;
                try { engine.speak(next); } catch { speechFailed(); }
            }, wait);
        } else {
            engine.speak(next);
        }
        return true;
    } catch {
        speechFailed();
        return false;
    }
}

// Once, so silence doesn't look like a fault. Nothing to explain when the reader chose it.
function sayWhySilent() {
    if (toldNoVoice || silentPacingOn()) return;
    toldNoVoice = true;
    announceReaderAction(`${isMacFirefox() ? 'Read aloud has no sound in Firefox on Mac.' : 'This device has no voice for this book’s language.'} Highlighting only.`);
}

// Without sound, an equation gets time by its symbols, not by its words: "script cap n is a member
// of" is quicker to see than to say. Only pacingTime reads this, so a symbol is two letters' worth.
function silentMathText(math) {
    const symbols = Array.from(math.querySelectorAll('mi, mn, mo, mtext, ms'), element => element.textContent.trim()).filter(Boolean);
    return symbols.map(text => text.length > 2 ? text : 'xx').join('');
}

function continueAfterPhrase() {
    const following = followingPiece();
    if (!following) {
        const cue = !page.silent && playSpeechStructureSounds(page.lastSpokenElement, null);
        if (cue) waitForTransition(finishPage, cue);
        else finishPage();
        return;
    }
    const listItem = 'li, [role~="listitem"]';
    const currentItem = page.current.element.closest(listItem);
    const followingItem = following.element.closest(listItem);
    if (currentItem && followingItem && currentItem !== followingItem) {
        waitForTransition(() => {
            const upcoming = followingPiece();
            if (upcoming) speakPiece(upcoming);
            else continueAfterPhrase();
        }, { delay: LIST_ITEM_PAUSE_MS, advanceOnPause: true });
    } else {
        speakPiece(following);
    }
}

function followingPiece() {
    const index = page.pieces.indexOf(page.current);
    return index < 0 ? null : page.pieces[index + 1];
}

function waitForTransition(continueReading, { delay, stop, advanceOnPause = false }) {
    const timer = setTimeout(() => {
        clearTransition();
        continueReading();
    }, delay);
    transition = { timer, stop, advanceOnPause };
}

function clearTransition() {
    if (!transition) return;
    const { timer, stop } = transition;
    transition = null;
    clearTimeout(timer);
    stop?.();
}

function watchCompletion(next, charIndex) {
    const remaining = Math.max(0, next.text.length - charIndex);
    watchUtterance(next, FINISH_MARGIN_MS + remaining * SLOW_CHARACTER_MS / next.rate);
}

function watchUtterance(next, timeout) {
    if (utterance !== next) return;
    clearTimeout(speechTimer);
    speechTimer = setTimeout(() => {
        // An engine can get stuck without sending an error or changing its speaking flag.
        if (utterance === next) speechFailed({ stalled: true });
    }, timeout);
}

function clearUtterance({ cancel = false } = {}) {
    clearTimeout(speechTimer);
    clearTimeout(pendingSpeak);
    const { silent } = utterance ?? {};
    if (silent) utterance.stop();
    utterance = null;
    if (cancel && !silent) {
        engine.cancel();
        canceledAt = performance.now();
    }
}

function speechFailed({ stalled = false } = {}) {
    clearUtterance({ cancel: stalled });
    onChange();
    announceReaderAction(stalled ? 'Read aloud stopped responding. Press Play to try again.'
        : 'Read aloud stopped. Press Play to try again.');
}

function finishPage() {
    page.current = null;
    page.lastSpokenElement = null;
    clearNarrationHighlight();
    onChange();
    if (page.leaving) return;
    const next = document.querySelector('#webbook-spine-nav a[rel=next][href]');
    if (next) {
        requestAutoplayForForwardSpineLink(next);
        next.click();
    } else {
        announceReaderAction(isContentsPage() ? 'End of contents.' : 'End of book.');
    }
}
