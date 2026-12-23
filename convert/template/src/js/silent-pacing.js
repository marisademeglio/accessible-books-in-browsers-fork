// Read-aloud without the sound: Play moves the highlight through the text at a reading pace, for
// anyone who'd rather not have the voice, or can't hear it, and for a language the device has no
// voice for. speech-player.js plays it like a spoken page, with a SilentUtterance for each phrase.
import { appendSetting } from './settings-sections.js';
import { optionElement, readSetting, writeSetting } from './stored-settings.js';

const PACING_KEY = 'webbook-silent-pacing';
const UNIT_KEY = 'webbook-pacing-unit';
const UNITS = [['phrase', 'Phrase'], ['sentence', 'Sentence'], ['paragraph', 'Paragraph']];

// About the pace of a voice at its normal speed: 160 words a minute in English
const LETTER_MS = 70;
const SYLLABIC_MS = 200; // Chinese, Japanese and Korean, where a character is a syllable or more
const COMMA_MS = 150;
const STOP_MS = 350;
const SHORTEST_MS = 500;

export function silentPacingOn() {
    return readSetting(PACING_KEY) === 'true';
}

export function pacingUnit() {
    const unit = readSetting(UNIT_KEY);
    return UNITS.some(([value]) => value === unit) ? unit : 'phrase';
}

export function pacingTime(text) {
    const count = pattern => text.match(pattern)?.length ?? 0;
    const syllabic = count(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu);
    return (count(/[\p{L}\p{N}]/gu) - syllabic) * LETTER_MS + syllabic * SYLLABIC_MS
        + count(/[,;:،、，；：]/gu) * COMMA_MS + count(/[.!?。！？।؟](?=\s|$)|[。！？।]/gu) * STOP_MS;
}

// Stands in for a SpeechSynthesisUtterance: the events speech-player.js uses, from a clock
export class SilentUtterance {
    silent = true;
    timers = [];
    constructor(text) { this.text = text; }

    // marks: the places in the text to report on the way
    start(marks = []) {
        const total = Math.max(SHORTEST_MS, pacingTime(this.text)) / this.rate;
        const all = pacingTime(this.text) || 1;
        for (const charIndex of marks) {
            this.timers.push(setTimeout(() => this.onboundary?.({ charIndex }), total * pacingTime(this.text.slice(0, charIndex)) / all));
        }
        const started = performance.now();
        const progress = setInterval(() => this.onprogress?.(Math.min(1, (performance.now() - started) / total)), 300);
        this.timers.push(progress, setTimeout(() => {
            this.stop();
            this.onend?.();
        }, total));
    }

    stop() {
        this.timers.forEach(clearTimeout);
        this.timers = [];
    }
}

export function initSilentPacing() {
    const changed = () => document.dispatchEvent(new CustomEvent('webbook:pacingchange'));
    const row = document.createElement('div');
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.id = 'webbook-silent-pacing-toggle';
    toggle.checked = silentPacingOn();
    const label = document.createElement('label');
    label.htmlFor = toggle.id;
    label.textContent = 'Read aloud without sound (highlight only)';
    toggle.addEventListener('change', () => {
        writeSetting(PACING_KEY, String(toggle.checked));
        changed();
    });
    row.append(label, toggle);
    appendSetting('narration', row);

    const unitRow = document.createElement('div');
    const unit = document.createElement('select');
    unit.id = 'webbook-pacing-unit-options';
    unit.append(...UNITS.map(([value, text]) => optionElement(value, text)));
    unit.value = pacingUnit();
    const unitLabel = document.createElement('label');
    unitLabel.htmlFor = unit.id;
    unitLabel.textContent = 'Without sound, highlight by';
    unit.addEventListener('change', () => {
        writeSetting(UNIT_KEY, unit.value);
        changed();
    });
    unitRow.append(unitLabel, unit);
    appendSetting('narration', unitRow);
}
