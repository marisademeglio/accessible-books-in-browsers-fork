// Build speech text and its DOM ranges together so excluded inline content cannot leak into an
// utterance or its highlight. This module does not depend on the speech engine.
const BLOCK = 'address, article, aside, blockquote, caption, dd, div, dl, dt, fieldset, figcaption, figure, footer, form, h1, h2, h3, h4, h5, h6, header, hr, legend, li, nav, ol, p, pre, section, table, tbody, td, th, thead, tr, ul, [role="heading"]';
const EXCLUDED = '.webbook, [data-webbook-reader], [hidden], [aria-hidden="true" i], audio, img, math, picture, rp, rt, script, style, svg, template, video';
// The reader's own boxes around a display equation (copy-content.js, and the converter's scrolling one)
const EQUATION_BOX = '[data-webbook-copy-unit], .webbook-copy-source, .webbook-equation-scroll';
// The box the converter puts a table in, so a wide one scrolls sideways: the table is the book's
const TABLE_BOX = '.webbook-table-scroll:not([hidden], [aria-hidden="true" i])';
const MAX_UTTERANCE_LENGTH = 200;

function languageTag(value, fallback) {
    if (!value?.trim()) return fallback;
    try { return Intl.getCanonicalLocales(value.trim())[0] ?? fallback; }
    catch { return fallback; }
}

export function speechPageLanguage(main) {
    const fallback = languageTag(main?.ownerDocument.documentElement.lang, '');
    return languageTag(main?.getAttribute('lang'), fallback);
}

// mathText(math, lang) gives the words for an equation, or null to leave it out. unit is how much a
// piece holds: a phrase, or without sound (silent-pacing.js) a sentence or a paragraph.
export function collectSpeechPieces(main, canRead = () => true, mathText = () => null, unit = 'phrase') {
    if (!main) return [];
    const doc = main.ownerDocument;
    const pieces = [];
    const segmenters = new Map();
    let chunks = [], text = '', group = 0;

    function segmenter(lang, granularity) {
        if (!Intl.Segmenter) return null;
        const key = lang + ':' + granularity;
        if (!segmenters.has(key)) {
            segmenters.set(key, new Intl.Segmenter(lang || undefined, { granularity }));
        }
        return segmenters.get(key);
    }

    function append(value, node, math) {
        if (!value) return;
        // "x is" after an equation that ends the element before it: keep the words apart
        if (!math && chunks.at(-1)?.math && /^[\p{L}\p{N}]/u.test(value)) text += ' ';
        chunks.push({ start: text.length, end: text.length + value.length, node, group, math });
        text += value;
    }

    function appendMath(math) {
        const words = mathText(math, lang);
        if (!words) return false;
        if (text && !/\s$/.test(text)) append(' ', null);
        append(words, math, true);
        return true;
    }

    let block = main, lang = speechPageLanguage(main);

    function flush() {
        if (text.trim()) {
            // Source indentation and soft wraps do not mark sentence endings in rendered text.
            const unwrapped = text.replace(/\s/gu, ' ');
            const sentences = unit === 'paragraph' ? [{ segment: unwrapped, index: 0 }] : segmenter(lang, 'sentence')?.segment(unwrapped)
                ?? Array.from(unwrapped.matchAll(/[^.!?。！？]*[.!?。！？]+|[^.!?。！？]+$/gu),
                    match => ({ segment: match[0], index: match.index }));
            let firstChunk = 0;
            for (const { segment, index } of sentences) {
                // An equation's own commas are pauses within it, not places to stop
                const inMath = at => chunks.some(chunk => chunk.math && chunk.start <= at && at < chunk.end);
                const spans = unit === 'phrase' ? splitSentence(segment, index, lang, segmenter, inMath)
                    : segment.trim() ? [[index + segment.length - segment.trimStart().length, index + segment.trimEnd().length]] : [];
                for (const [start, end] of spans) {
                    while (chunks[firstChunk]?.end <= start) firstChunk++;
                    const ranges = rangesForText(doc, chunks, firstChunk, start, end);
                    if (ranges.length) {
                        const piece = { text: text.slice(start, end).replace(/\s+/gu, ' '), lang, element: block, ranges };
                        // Where each equation ends in the piece's text, to carry on reading after it
                        const maths = chunks.filter(chunk => chunk.math && chunk.start < end && chunk.end > start)
                            .map(chunk => ({ math: chunk.node, end: text.slice(start, Math.min(end, chunk.end)).replace(/\s+/gu, ' ').length }));
                        if (maths.length) {
                            piece.maths = maths;
                            const parts = unit === 'phrase' ? partsAroundMath(doc, chunks, text, start, end) : [];
                            if (parts.length > 1) piece.parts = parts;
                        }
                        pieces.push(piece);
                    }
                }
            }
        }
        chunks = [];
        text = '';
    }

    function visit(element, parentBlock, parentLang) {
        if (element.localName === 'math' && canRead(element)
            && !element.matches('[hidden], [aria-hidden="true" i]') && appendMath(element)) return;
        const holdsSpokenMath = element.matches(EQUATION_BOX) && !element.matches('[hidden], [aria-hidden="true" i]')
            && Array.from(element.querySelectorAll('math')).some(math => mathText(math, languageTag(math.closest('[lang]')?.getAttribute('lang'), lang)));
        if ((element.matches(EXCLUDED) && !holdsSpokenMath && !element.matches(TABLE_BOX)) || element.matches('[data-webbook-copy-control]') || !canRead(element)) {
            if (element.matches('img, math, picture, svg')) append(' ', null);
            group++;
            return;
        }
        const style = doc.defaultView.getComputedStyle(element);
        if (style.display === 'none') {
            group++;
            return;
        }
        if (element.localName === 'br') {
            append('\n', null);
            return;
        }
        const ownBlock = element.matches(BLOCK) ? element : parentBlock;
        const ownLang = languageTag(element.getAttribute('lang'), parentLang);
        const boundary = block !== ownBlock || lang !== ownLang;
        if (boundary) {
            flush();
            block = ownBlock;
            lang = ownLang;
        }
        const visibleText = style.visibility !== 'hidden' && style.visibility !== 'collapse';
        const summary = element.matches('details:not([open])') ? element.querySelector(':scope > summary') : undefined;
        for (const child of element.childNodes) {
            if (summary !== undefined && child !== summary) {
                group++;
            } else if (child.nodeType === 1) {
                visit(child, ownBlock, ownLang);
            } else if (child.nodeType === 3) {
                if (visibleText) append(child.data, child);
                else group++;
            }
        }
        if (boundary) {
            flush();
            block = parentBlock;
            lang = parentLang;
        }
    }

    visit(main, block, lang);
    flush();
    return pieces;
}

function* splitSentence(sentence, offset, lang, segmenter, inMath) {
    let start = 0;
    for (const comma of sentence.matchAll(/[,،、，][\p{Pe}\p{Pf}"']*/gu)) {
        if (inMath(offset + comma.index)) continue;
        const before = sentence.slice(Math.max(0, comma.index - 2), comma.index);
        const after = sentence.slice(comma.index + 1, comma.index + 3);
        if (/\p{Nd}$/u.test(before) && /^\p{Nd}/u.test(after)) continue;
        const end = comma.index + comma[0].length;
        yield* splitLongPhrase(sentence.slice(start, end), offset + start, lang, segmenter);
        start = end;
    }
    yield* splitLongPhrase(sentence.slice(start), offset + start, lang, segmenter);
}

function* splitLongPhrase(phrase, offset, lang, segmenter) {
    let start = phrase.length - phrase.trimStart().length;
    const end = phrase.trimEnd().length;
    if (start >= end) return;

    if (end - start > MAX_UTTERANCE_LENGTH) {
        const clauses = Array.from(phrase.matchAll(/[:;–—-](?=\s|$)|[；：]/gu),
            match => match.index + match[0].length);
        const words = Array.from(segmenter(lang, 'word')?.segment(phrase) ?? phrase.matchAll(/\S+\s*/gu),
            word => word.index + (word.segment ?? word[0]).length);
        while (end - start > MAX_UTTERANCE_LENGTH) {
            const limit = start + MAX_UTTERANCE_LENGTH;
            const clause = clauses.filter(index => index > start && index <= limit).at(-1);
            const word = words.filter(index => index > start && index <= limit).at(-1);
            let cut = clause ?? word ?? limit;
            // Avoid splitting a UTF-16 surrogate pair when a single token exceeds the limit.
            if (!clause && !word && /[\uD800-\uDBFF]/u.test(phrase[cut - 1])) cut--;
            yield [offset + start, offset + start + phrase.slice(start, cut).trimEnd().length];
            start = cut;
            while (start < end && /\s/u.test(phrase[start])) start++;
        }
    }
    if (start < end) yield [offset + start, offset + end];
}

// A phrase's words and its equations apart, each with where it starts in the phrase's text, so the
// highlight can go from one to the next as they're spoken
function partsAroundMath(doc, chunks, text, start, end) {
    const cuts = new Set([start, end]);
    for (const chunk of chunks) {
        if (!chunk.math || chunk.end <= start || chunk.start >= end) continue;
        cuts.add(Math.max(start, chunk.start));
        cuts.add(Math.min(end, chunk.end));
    }
    const parts = [], places = Array.from(cuts).sort((a, b) => a - b);
    for (let i = 0; i < places.length - 1; i++) {
        const [from, to] = [places[i], places[i + 1]];
        // Only a space or a comma between equations, say
        if (!/[\p{L}\p{N}]/u.test(text.slice(from, to))) continue;
        const ranges = rangesForText(doc, chunks, chunks.findIndex(chunk => chunk.end > from), from, to);
        if (ranges.length) parts.push({ start: text.slice(start, from).replace(/\s+/gu, ' ').length, ranges });
    }
    return parts;
}

function rangesForText(doc, chunks, firstChunk, start, end) {
    const ranges = [];
    let group = null, range;
    for (let i = firstChunk; i < chunks.length && chunks[i].start < end; i++) {
        const chunk = chunks[i];
        if (!chunk.node) continue;
        if (group !== chunk.group) {
            group = chunk.group;
            range = doc.createRange();
            if (chunk.math) range.setStartBefore(chunk.node);
            else range.setStart(chunk.node, Math.max(0, start - chunk.start));
            ranges.push(range);
        }
        if (chunk.math) range.setEndAfter(chunk.node);
        else range.setEnd(chunk.node, Math.min(chunk.end, end) - chunk.start);
    }
    return ranges;
}
