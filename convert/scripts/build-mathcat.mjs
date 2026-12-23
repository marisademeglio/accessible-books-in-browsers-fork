// Builds MathCAT for the reader: release-assets/mathcat.wasm, which only channel releases carry,
// and its JavaScript, template/src/js/vendor/mathcat.js. Run by hand, only to update MathCAT; both files are committed.
// Needs Rust with the wasm32-unknown-unknown target, and diplomat-tool 0.16 (cargo install
// diplomat-tool --version ^0.16; or set DIPLOMAT_TOOL). English speech only, to keep the file small.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const SOURCES = {
    MathCATForJS: '80eddcd46a514aee81be7ad4ea8e6b90b357eb83',
    MathCAT: '8bfdccae61016c10be0f6162f7c0fa41e7c4eaa0',
};
const js = fileURLToPath(new URL('../template/src/js/', import.meta.url));
const output = fileURLToPath(new URL('../release-assets/mathcat.wasm', import.meta.url));
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'webbook-mathcat-'));
const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: ['ignore', 'inherit', 'inherit'] });

async function change(file, from, to) {
    const text = await fs.readFile(file, 'utf8');
    if (!text.includes(from)) throw new Error(`${path.basename(file)} has changed: "${from}" not found.`);
    await fs.writeFile(file, text.replace(from, to));
}

try {
    for (const [name, commit] of Object.entries(SOURCES)) {
        const folder = path.join(work, name);
        await fs.mkdir(folder);
        run('git', ['init', '-q'], folder);
        run('git', ['fetch', '-q', '--depth', '1', `https://github.com/daisy/${name}`, commit], folder);
        run('git', ['checkout', '-q', 'FETCH_HEAD'], folder);
    }
    const crate = path.join(work, 'MathCATForJS');
    await change(path.join(crate, 'Cargo.toml'),
        'mathcat = { git = "https://github.com/daisy/MathCAT.git", branch = "main" }',
        'mathcat = { path = "../MathCAT", default-features = false, features = ["lang-en", "braille-ueb"] }');
    await fs.appendFile(path.join(crate, 'Cargo.toml'),
        '\n[profile.release]\nopt-level = "s"\nlto = true\ncodegen-units = 1\nstrip = true\npanic = "abort"\n');
    // The generated JavaScript drops text written by a function that also returns a boolean
    const lib = path.join(crate, 'src/lib.rs');
    await change(lib, 'pub fn get(&self, index: usize, write: &mut DiplomatWrite) -> bool {',
        'pub fn get(&self, index: usize, write: &mut DiplomatWrite) -> Result<(), ()> {');
    await change(lib, '                    true\n', '                    Ok(())\n');
    await change(lib, 'None => false,', 'None => Err(()),');

    run('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '--no-default-features',
        '--features', 'include-zip', '--lib'], crate);
    run(process.env.DIPLOMAT_TOOL || 'diplomat-tool', ['js', 'bindings', '-e', 'src/lib.rs'], crate);

    // The generated loader fetches the file as soon as it's imported, from a path in a config file.
    // The reader says where it is instead. The two __wbindgen modules are left over from a
    // dependency (getrandom, through zip); MathCAT never calls them.
    const loader = path.join(crate, 'bindings/diplomat-wasm.mjs');
    const generated = await fs.readFile(loader, 'utf8');
    const imports = generated.match(/const imports = \{\n([\s\S]*?\n\})\n\}\n/);
    if (!imports) throw new Error('The generated loader has changed.');
    await fs.writeFile(loader, `import {readString8} from './diplomat-runtime.mjs'
let wasm;
const unused = () => 0;
const imports = {
__wbindgen_placeholder__: { __wbindgen_describe: unused },
__wbindgen_externref_xform__: { __wbindgen_externref_statics_end: unused, __wbindgen_externref_table_set_null: unused, __wbindgen_externref_table_grow: unused },
${imports[1]}
};
export async function init(bytes) {
    wasm = (await WebAssembly.instantiate(bytes, imports)).instance.exports;
    wasm.diplomat_init();
}
export { wasm as default };
`);
    const wasm = path.join(crate, 'target/wasm32-unknown-unknown/release/libmathcat_js.wasm');
    await fs.writeFile(path.join(crate, 'entry.mjs'),
        "export { init } from './bindings/diplomat-wasm.mjs';\nexport { MathCat } from './bindings/MathCat.mjs';\n"
            + `export const wasmSHA256 = '${createHash('sha256').update(await fs.readFile(wasm)).digest('hex')}';\n`);
    const license = await fs.readFile(path.join(crate, 'LICENSE'), 'utf8');
    await build({ entryPoints: [path.join(crate, 'entry.mjs')], bundle: true, format: 'esm', target: 'es2022',
        outfile: path.join(js, 'vendor/mathcat.js'), logLevel: 'error',
        banner: { js: `/*! MathCAT and MathCATForJS, https://github.com/daisy/MathCAT\n${license.trim()}\n*/` } });
    await fs.copyFile(wasm, output);
    console.log(`mathcat.wasm: ${(await fs.stat(output)).size} bytes`);
} finally {
    await fs.rm(work, { recursive: true, force: true });
}
