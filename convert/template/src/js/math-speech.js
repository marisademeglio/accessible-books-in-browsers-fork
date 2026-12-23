// Words for equations, and moving through their parts, from MathCAT (vendor/mathcat.README.md).
// Only a reader release from the update channel has it; a book's own reader leaves equations out.
// Loaded only on a page with equations. MathCAT holds one equation at a time, so words for a whole
// page are prepared ahead, in short turns, and exploring an equation holds that off.

import { sha256 } from './offline-resources.js';

let engine = null;
let loading = null;
let failed = false;
let held = null;       // The equation MathCAT has now: { math, ids, parsed }
let exploring = false;
let resumePreparing = null;
const spoken = new WeakMap();
const TURN_MS = 12;

export function mathLanguageSupported(lang) {
    return /^en(?:-|$)/i.test(lang ?? '');
}

export function languageOfMath(math) {
    return math.closest('[lang]')?.getAttribute('lang') ?? '';
}

// Next to the release's script, which runs from a blob: URL, so import.meta.url can't say where that
// is; the bootstrap does (contracts/v0.md). Null in a book's own reader.
export function engineURL() {
    const ui = globalThis.window?.webbookUI;
    return ui && !ui.local && ui.script ? new URL('mathcat.wasm', ui.script).href : null;
}

export function mathSpeechAvailable() {
    return Boolean(engine || engineURL());
}

async function fetchEngine() {
    const response = await fetch(engineURL(), { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error(`mathcat.wasm: ${response.status}`);
    return response.arrayBuffer();
}

function loadMathEngine() {
    return loading ??= (async () => {
        const [{ init, MathCat, wasmSHA256 }, bytes] = await Promise.all([import('./vendor/mathcat.js'), fetchEngine()]);
        // A release's files are checked before they're used, as the bootstrap does for its script
        if (await sha256(bytes) !== wasmSHA256) throw new Error('mathcat.wasm arrived damaged (checksum mismatch)');
        await init(bytes);
        MathCat.setRulesDir('Rules');
        for (const [name, value] of [['Language', 'en'], ['TTS', 'None'], ['SpeechStyle', 'ClearSpeak'],
            ['Verbosity', 'Medium'], ['NavMode', 'Enhanced']]) MathCat.setPreference(name, value);
        engine = MathCat;
        failed = false;
    })().catch(error => {
        loading = null; // A later page can try again
        failed = true;
        throw error;
    });
}

// For tests, which have no WebAssembly file to fetch
export function setMathEngine(replacement) {
    engine = replacement;
    held = null;
    failed = false;
}

function hold(math) {
    if (held?.math === math) return;
    held = null;
    const clone = math.cloneNode(true);
    const originals = [math, ...math.querySelectorAll('*')];
    const ids = new Map();
    // Ids of our own, since a book's equations rarely have them, to find each part on the page again
    [clone, ...clone.querySelectorAll('*')].forEach((element, index) => {
        const id = `w${index}`;
        element.setAttribute('id', id);
        ids.set(id, originals[index]);
    });
    const view = math.ownerDocument.defaultView;
    const tidied = engine.setMathml(new view.XMLSerializer().serializeToString(clone));
    held = { math, ids, tidied, parsed: null };
}

const tidy = text => text.replace(/\s+/g, ' ').trim();

// Speaks each equation in an element once, a few at a time so the page stays responsive
export async function prepareMathSpeech(root) {
    if (!mathSpeechAvailable()) return false;
    const equations = Array.from(root.querySelectorAll('math')).filter(math => !spoken.has(math)
        && mathLanguageSupported(languageOfMath(math)));
    if (!equations.length) return false;
    await ensureEngine();
    let turn = performance.now();
    for (const math of equations) {
        if (exploring) await new Promise(resolve => { resumePreparing = resolve; });
        if (!math.isConnected) return false;
        describe(math);
        if (performance.now() - turn > TURN_MS) {
            await new Promise(resolve => setTimeout(resolve));
            turn = performance.now();
        }
    }
    return true;
}

function describe(math) {
    if (!spoken.has(math)) {
        let text = '';
        try {
            hold(math);
            text = tidy(engine.getSpokenText());
        } catch { /* mathText has something to say instead */ }
        spoken.set(math, text);
    }
    return spoken.get(math);
}

// Some books' alttext is words; others have TeX, a lone symbol or nothing
function alternativeWords(math) {
    const text = tidy(math.getAttribute('alttext') ?? '');
    return /\p{L}{3,}/u.test(text) && !/[\\{}^_$]/.test(text) ? text : '';
}

// What read-aloud says for an equation, or null to leave it out: any in a book's own reader, an empty one, one whose words
// aren't ready yet, or one in a language there are no words for
export function mathText(math, lang) {
    if (!mathSpeechAvailable() || !math.textContent.trim()) return null;
    const supported = mathLanguageSupported(lang);
    if (supported && spoken.get(math)) return spoken.get(math);
    if (supported && !failed && !spoken.has(math)) return null;
    return alternativeWords(math) || (supported ? 'equation' : null);
}

export async function startExploring(math) {
    await ensureEngine();
    exploring = true;
    try {
        held = null; // From the top, whatever was explored before
        hold(math);
        return tidy(engine.getSpokenText());
    } catch (error) {
        stopExploring();
        throw error;
    }
}

function ensureEngine() {
    return engine ? undefined : loadMathEngine();
}

export function stopExploring() {
    exploring = false;
    resumePreparing?.();
    resumePreparing = null;
}

// Runs one of MathCAT's navigation commands on the equation being explored: what to say, and the
// elements on the page to highlight
export function moveInMath(command) {
    const text = tidy(engine.doNavigateCommand(command));
    const list = engine.getNavigationHighlightIds().ids();
    const ids = [];
    for (let i = 0; i < list.len(); i++) ids.push(list.get(i));
    return { text, elements: elementsFor(ids) };
}

// MathCAT adds groups of its own (around "2a", say): those stand for the page's elements inside them
function elementsFor(ids) {
    const found = new Set();
    for (const id of ids) {
        if (held.ids.has(id)) {
            found.add(held.ids.get(id));
            continue;
        }
        const view = held.math.ownerDocument.defaultView;
        held.parsed ??= new view.DOMParser().parseFromString(held.tidied, 'application/xml');
        const group = Array.from(held.parsed.querySelectorAll('[id]')).find(element => element.id === id);
        for (const element of group?.querySelectorAll('[id]') ?? []) {
            if (held.ids.has(element.id)) found.add(held.ids.get(element.id));
        }
    }
    const elements = Array.from(found).filter(element => ![...found].some(other => other !== element && other.contains(element)));
    return elements.length ? elements : [held.math];
}
