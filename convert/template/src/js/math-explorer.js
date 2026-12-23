// Exploring an equation (explorer.js): in to its parts, between them and back out. The words and the
// moves come from MathCAT (math-speech.js).

import { registerExplorer } from './explorer.js';
import { equationHere } from './copy-content.js';
import { lastNarratedElement } from './narration-position.js';
import { canPlay } from './skippability.js';
import { languageOfMath, mathLanguageSupported, mathSpeechAvailable, moveInMath, startExploring, stopExploring } from './math-speech.js';
import { currentSpeechMath, speechAvailable } from './speech-player.js';

const COMMANDS = { up: 'ZoomOut', left: 'MovePrevious', right: 'MoveNext', down: 'ZoomIn' };

export function initMathExplorer() {
    registerExplorer({
        id: 'equation', name: 'equation',
        key: 'KeyM', // M for math: free in the screen readers' and browsers' Alt+Shift letters used here
        all: () => equationsIn(document.querySelector('main')),
        within: equationsIn,
        explorable, beingRead,
        chosen: () => equationHere(undefined, document.activeElement, null).math,
        language: languageOfMath,
        open: async math => ({ title: `Explore ${nameOf(math)}`, text: await startExploring(math), elements: [math] }),
        move: direction => moveInMath(COMMANDS[direction]),
        step: delta => moveInMath(delta < 0 ? 'MovePrevious' : 'MoveNext'),
        whereAmI: () => moveInMath('WhereAmI').text,
        close: () => stopExploring(),
        buttons: [
            { direction: 'up', text: 'Out', label: 'Out to the larger part' },
            { direction: 'left', text: 'Previous', label: 'Previous part' },
            { direction: 'right', text: 'Next', label: 'Next part' },
            { direction: 'down', text: 'In', label: 'In to a smaller part' }
        ]
    });
}

function explorable(math) {
    return Boolean(mathSpeechAvailable() && math?.isConnected && math.textContent.trim() && !math.closest('[hidden], [aria-hidden="true"]')
        && mathLanguageSupported(languageOfMath(math)) && canPlay(math));
}

function equationsIn(element) {
    return Array.from(element?.querySelectorAll('math') ?? []).filter(explorable);
}

// The equation reading is at
function beingRead() {
    const spoken = currentSpeechMath().find(explorable);
    if (spoken || speechAvailable()) return spoken ?? null;
    const narrated = lastNarratedElement();
    if (!narrated) return null;
    return [narrated, ...narrated.querySelectorAll('math')].find(element => element.localName === 'math' && explorable(element)) ?? null;
}

// "equation 1.4", from the book's own number for it, or just "equation"
function nameOf(math) {
    const number = math.closest('.webbook-equation')?.querySelector('.webbook-equation-number')?.textContent.trim().replace(/^\((.*)\)$/, '$1');
    return number ? `equation ${number}` : 'equation';
}
