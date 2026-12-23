import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { init, MathCat, wasmSHA256 } from '../src/js/vendor/mathcat.js';
import { engineURL, mathText, moveInMath, prepareMathSpeech, setMathEngine, startExploring, stopExploring } from '../src/js/math-speech.js';
import { collectSpeechPieces } from '../src/js/speech-text.js';
import { sha256 } from '../src/js/offline-resources.js';

await init(await readFile(new URL('../src/js/mathcat.wasm', import.meta.url)));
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

test('the engine loads from beside the reader in use, and matches its checksum', async t => {
    const before = [globalThis.window, globalThis.document];
    t.after(() => { [globalThis.window, globalThis.document] = before; });
    globalThis.window = {};
    globalThis.document = { baseURI: 'https://books.example/book/chapter.html' };
    assert.equal(engineURL(), 'https://books.example/book/src/js/mathcat.wasm');
    window.webbookUI = { script: 'https://channel.example/v0/2026-12-23/main.js' };
    assert.equal(engineURL(), 'https://channel.example/v0/2026-12-23/mathcat.wasm');
    assert.equal(await sha256(await readFile(new URL('../src/js/mathcat.wasm', import.meta.url))), wasmSHA256);
});
