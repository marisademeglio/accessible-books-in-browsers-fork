import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { init, MathCat, wasmSHA256 } from '../src/js/vendor/mathcat.js';
import { engineURL, mathText, moveInMath, prepareMathSpeech, setMathEngine, startExploring, stopExploring } from '../src/js/math-speech.js';
import { collectSpeechPieces } from '../src/js/speech-text.js';
import { sha256 } from '../src/js/offline-resources.js';

await init(await readFile(new URL('../../release-assets/mathcat.wasm', import.meta.url)));
MathCat.setRulesDir('Rules');
for (const [name, value] of [['Language', 'en'], ['TTS', 'None'], ['SpeechStyle', 'ClearSpeak']]) MathCat.setPreference(name, value);

const fraction = '<math><mi>x</mi><mo>=</mo><mfrac><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow><mrow><mn>2</mn><mi>c</mi></mrow></mfrac></math>';

async function pieces(html, engine = MathCat) {
    const doc = new JSDOM(html).window.document;
    setMathEngine(engine);
    const main = doc.querySelector('main');
    await prepareMathSpeech(main).catch(() => {});
    return { doc, content: collectSpeechPieces(main, undefined, mathText) };
}

test('an equation is read in its sentence and highlighted with it', async () => {
    const { doc, content } = await pieces(`<main lang="en"><p>Here ${fraction} is small, and so is <math><mi>y</mi></math>.</p></main>`);
    assert.equal(content.length, 2);
    assert.match(content[0].text, /^Here x is equal to; .*a plus b.*2 c is small,$/);
    assert.equal(content[1].text, 'and so is y.');
    assert.equal(content[0].ranges.length, 1);
    assert.equal(content[0].ranges[0].intersectsNode(doc.querySelector('mfrac')), true);
    const { math, end } = content[0].maths[0];
    assert.equal(math, doc.querySelector('math'));
    assert.equal(content[0].text.slice(end), ' is small,');
});

test('a phrase’s words and its equation are highlighted apart, at the place each starts', async () => {
    const { doc, content } = await pieces(`<main lang="en"><p>The sum <math><mi>x</mi></math> is
        small, <math><mi>y</mi></math>, too.</p></main>`);
    const [first] = content;
    assert.equal(first.text, 'The sum x is small,');
    assert.deepEqual(first.parts.map(part => first.text.slice(part.start).trim()), ['The sum x is small,', 'x is small,', 'is small,']);
    const math = doc.querySelector('math');
    assert.deepEqual(first.parts.map(part => part.ranges.some(range => range.intersectsNode(math.firstChild))), [false, true, false]);
    assert.equal(content[1].parts, undefined);
});

test('a display equation is read inside the boxes the reader puts around it, without their controls', async () => {
    const html = `<main lang="en"><p>Before.</p><div class="webbook-equation"><span class="webbook-equation-scroll" data-webbook-reader>
        <span class="webbook-copy-unit" data-webbook-reader data-webbook-copy-unit><span class="webbook-copy-source" data-webbook-reader>
        <math display="block"><mi>x</mi><mo>=</mo><mn>1</mn></math></span><button data-webbook-copy-control>Copy</button></span></span>
        <span class="webbook-equation-number">(1.6)</span></div><p>After.</p></main>`;
    const { content } = await pieces(html);
    assert.deepEqual(content.map(piece => piece.text), ['Before.', 'x is equal to 1 (1.6)', 'After.']);
    const doc = new JSDOM(html).window.document;
    assert.deepEqual(collectSpeechPieces(doc.querySelector('main')).map(piece => piece.text), ['Before.', '(1.6)', 'After.']);
});

test('an equation without words uses alttext that has words, or its name, and never a blank', async () => {
    const broken = { setMathml() { throw new Error('unsupported'); } };
    const { content } = await pieces(`<main lang="en"><p>One <math alttext="x squared"><mi>x</mi></math>.</p>
        <p>Two <math alttext="\\frac{alpha}{2}"><mi>x</mi></math>.</p><p>Three <math alttext=""></math>.</p></main>`, broken);
    assert.deepEqual(content.map(piece => piece.text), ['One x squared.', 'Two equation.', 'Three .']);
});

test('without words in the page’s language, equations are left out', async () => {
    const { content } = await pieces(`<main lang="fr"><p>Voici ${fraction} ici.</p></main>`);
    assert.deepEqual(content.map(piece => piece.text), ['Voici ici.']);
});

test('moving in an equation finds each part on the page', async () => {
    const doc = new JSDOM(`<main lang="en">${fraction}</main>`).window.document;
    const math = doc.querySelector('math');
    const $ = selector => doc.querySelector(selector);
    setMathEngine(MathCat);
    assert.match(await startExploring(math), /^x is equal to/);
    assert.deepEqual(moveInMath('ZoomIn'), { text: 'x', elements: [$('mi')] });
    moveInMath('MoveNext');
    assert.deepEqual(moveInMath('MoveNext').elements, [$('mfrac')]);
    assert.deepEqual(moveInMath('ZoomIn').elements, [$('mfrac > mrow')]);
    assert.deepEqual(moveInMath('MoveNext').elements, [$('mfrac > mrow:last-child')]);
    assert.deepEqual(moveInMath('ZoomOutAll').elements.length > 0, true);
    assert.equal(math.hasAttribute('id'), false);
    stopExploring();
});

test('the engine comes from the release in use, matches its checksum, and a book’s own reader has none', async t => {
    const before = globalThis.window;
    t.after(() => { globalThis.window = before; });
    globalThis.window = { webbookUI: { script: 'https://channel.example/v0/2026-12-23/main.js' } };
    assert.equal(engineURL(), 'https://channel.example/v0/2026-12-23/mathcat.wasm');
    assert.equal(await sha256(await readFile(new URL('../../release-assets/mathcat.wasm', import.meta.url))), wasmSHA256);

    window.webbookUI = { local: true, script: 'https://books.example/book/src/js/main.js' };
    assert.equal(engineURL(), null);
    const doc = new JSDOM(`<main lang="en"><p>Here ${fraction} ends.</p></main>`).window.document;
    setMathEngine(null);
    assert.equal(await prepareMathSpeech(doc.querySelector('main')), false);
    assert.deepEqual(collectSpeechPieces(doc.querySelector('main'), undefined, mathText).map(piece => piece.text), ['Here ends.']);
});

test('a highlighted equation is colored as an element, since Safari paints no highlight on math', async t => {
    const { doc, content } = await pieces(`<main lang="en"><p>Here ${fraction} ends.</p><math display="block"><mrow><mi>z</mi></mrow></math></main>`);
    const before = [globalThis.window, globalThis.document, globalThis.CustomEvent, globalThis.requestAnimationFrame];
    [globalThis.window, globalThis.document, globalThis.CustomEvent, globalThis.requestAnimationFrame] = [doc.defaultView, doc, doc.defaultView.CustomEvent, run => run()];
    t.after(() => { [globalThis.window, globalThis.document, globalThis.CustomEvent, globalThis.requestAnimationFrame] = before; });
    const { clearNarrationHighlight, highlightRanges } = await import('../src/js/narration-position.js');
    const marked = () => Array.from(doc.querySelectorAll('[data-webbook-highlighted-math]'), element => element.localName);
    const [first, last] = [content[0], content.at(-1)];
    const show = (ranges, element) => { highlightRanges(ranges, element); return marked(); };
    assert.deepEqual(show(first.ranges, first.element), ['math']);
    assert.deepEqual(show(first.parts[0].ranges, first.element), []);
    assert.deepEqual(show(first.parts[1].ranges, first.element), ['math']);
    // Not a display equation's own box, as wide as the page
    assert.deepEqual(show(last.ranges, last.element), ['mrow']);
    clearNarrationHighlight();
    assert.deepEqual(marked(), []);
});
