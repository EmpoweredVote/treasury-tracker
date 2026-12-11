import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as acorn from 'acorn';

/**
 * ⛔⛔⛔ IMPORTING A LOADER RUNS IT.
 *
 * `node -e "import('./scripts/loadSacramentoCSV.js')"`, meant as a check that the
 * module imports cleanly, ran the entire loader against the live database. The
 * file ended in a bare `main().catch(...)`, and a bare call at module top level
 * executes on import exactly as it does on `node <file>`. Clearing SUPABASE_* from
 * the shell does not help: `loadEnv()` re-reads .env off disk.
 *
 * ⭐ THE SILENT FAILURE IS THE ONE TO FEAR, NOT THE LOUD ONE. A guard that never
 * fires turns a loader into a no-op: it runs, prints nothing, exits 0, and the
 * data it was supposed to write is simply absent. Several guards already in this
 * repo match a HARDCODED BASENAME (`argv[1].endsWith('fetchIaDomCounty.mjs')`),
 * which stops firing the day the file is renamed. So it is not enough to assert
 * that a guard EXISTS — these tests assert that each one actually SELECTS, by
 * evaluating it against the real path of the file that carries it.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SCRIPTS = path.join(ROOT, 'scripts');

// Entry points. A top-level `loadEnv()` or `console.log()` is an incidental side
// effect; these names are the ones that DO THE WORK.
const ENTRY = /^(main|run|start|cli|go|execute|doIt)$/;

function allScripts(dir = SCRIPTS, out = []) {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) allScripts(p, out);
    else if (/\.(mjs|js)$/.test(e)) out.push(p);
  }
  return out;
}

function parse(src) {
  return acorn.parse(src, {
    ecmaVersion: 'latest', sourceType: 'module',
    allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true, locations: true,
  });
}

/** the root identifier of a call chain: main().then().catch() -> "main" */
function rootName(node) {
  let n = node;
  for (let i = 0; i < 40; i++) {
    if (n.type === 'AwaitExpression') { n = n.argument; continue; }
    if (n.type === 'CallExpression') { n = n.callee; continue; }
    if (n.type === 'MemberExpression') { n = n.object; continue; }
    break;
  }
  return n.type === 'Identifier' ? n.name : null;
}

const GUARDISH = /import\.meta|require\.main|argv\[1\]|isMain|isDirect/;

function inspect(file) {
  const src = readFileSync(file, 'utf8');
  let ast;
  try { ast = parse(src); } catch { return null; }
  const bareEntryCalls = [];
  const guards = [];
  for (const st of ast.body) {
    if (st.type === 'ExpressionStatement') {
      let e = st.expression;
      if (e.type === 'AwaitExpression') e = e.argument;
      if (e.type === 'CallExpression') {
        const name = rootName(st.expression);
        if (name && ENTRY.test(name)) bareEntryCalls.push({ name, line: st.loc.start.line });
      }
    }
    if (st.type === 'IfStatement') {
      const test = src.slice(st.test.start, st.test.end);
      if (GUARDISH.test(test)) guards.push({ test, line: st.loc.start.line });
    }
  }
  return { src, ast, bareEntryCalls, guards };
}

const FILES = allScripts();

describe('every script keeps its work behind an entry-point guard', () => {
  it('finds the scripts to check', () => {
    expect(FILES.length, 'no scripts found — the scan is broken, not the fleet').toBeGreaterThan(300);
  });

  it('has NO script whose entry point runs on import', () => {
    const offenders = [];
    for (const f of FILES) {
      const info = inspect(f);
      if (!info) continue;
      for (const c of info.bareEntryCalls) {
        offenders.push(`${path.relative(ROOT, f).replace(/\\/g, '/')}:${c.line}  ${c.name}()`);
      }
    }
    expect(
      offenders,
      `${offenders.length} script(s) call their entry point at module top level, so\n` +
      `importing the file RUNS it. Wrap the call:\n\n` +
      `  const isMain = process.argv[1] && import.meta.filename === process.argv[1];\n` +
      `  if (isMain) <the original call, unchanged>\n\n` +
      offenders.slice(0, 40).join('\n'),
    ).toEqual([]);
  });
});

describe('each guard actually selects — no silent no-ops', () => {
  /**
   * ⚠⚠ THIS CHECK IS PLATFORM-SPECIFIC, AND THAT IS THE POINT. It evaluates each
   * guard against the paths THIS machine really produces, so Windows and Linux
   * reach different verdicts on the same line — which is exactly how a guard
   * breaks. `fetchAustinTravis.mjs` carried
   *     import.meta.url === `file:///${argv[1].replace(/\\/g, '/')}`
   * which matches on Windows (argv[1] is `C:\…`) and NEVER matches on Linux
   * (argv[1] is already `/home/…`, so the template yields four slashes). It ran
   * green on a developer's Windows box and was a silent no-op on CI for months.
   * This suite caught it on the first CI run and nowhere else.
   *
   * So: the fleet is covered by the UNION of the platforms this runs on, not by
   * any single run. Do not "simplify" this to a string comparison against a
   * fixed expected form — a syntactic check cannot tell a working guard from a
   * broken one, and there are 20+ working shapes here.
   */
  /**
   * Evaluates a guard's test expression as a pure function of
   * (import.meta.url, process.argv[1]). Nothing from the script runs.
   */
  function evaluateGuard(test, src, ast, absPath) {
    let expr = test.trim();
    if (/^[A-Za-z_$][\w$]*$/.test(expr)) {
      for (const d of ast.body) {
        if (d.type !== 'VariableDeclaration') continue;
        for (const dec of d.declarations) {
          if (dec.id.type === 'Identifier' && dec.id.name === expr && dec.init) {
            expr = src.slice(dec.init.start, dec.init.end);
          }
        }
      }
    }
    if (/\bimport\s*\(/.test(expr) || /^[A-Za-z_$][\w$]*$/.test(expr)) return null; // not statically evaluable
    const body = expr
      .replace(/import\.meta\.filename/g, '__META_FILENAME__')
      .replace(/import\.meta\.dirname/g, '__META_DIRNAME__')
      .replace(/import\.meta\.url/g, '__META_URL__');
    let fn;
    try {
      fn = new Function(
        '__META_URL__', '__META_FILENAME__', '__META_DIRNAME__',
        'process', 'fileURLToPath', 'pathToFileURL', 'path', 'basename', 'resolve', 'require',
        `"use strict"; return (${body});`,
      );
    } catch { return null; }
    const call = (argv1) => fn(
      pathToFileURL(absPath).href, absPath, path.dirname(absPath),
      { argv: ['node', argv1], platform: process.platform, env: {} },
      fileURLToPath, pathToFileURL, path, path.basename, path.resolve, { main: null },
    );
    try {
      return { direct: !!call(absPath), imported: !!call(path.join(SCRIPTS, '__a_different_entry__.mjs')) };
    } catch { return null; }
  }

  it('fires on a direct run and NOT on an import, for every guard in scripts/', () => {
    const neverFires = [];
    const firesOnImport = [];
    let checked = 0;
    for (const f of FILES) {
      const info = inspect(f);
      if (!info) continue;
      for (const g of info.guards) {
        const r = evaluateGuard(g.test, info.src, info.ast, f);
        if (!r) continue;
        checked++;
        const where = `${path.relative(ROOT, f).replace(/\\/g, '/')}:${g.line}  ${g.test.replace(/\s+/g, ' ').slice(0, 90)}`;
        if (!r.direct) neverFires.push(where);
        else if (r.imported) firesOnImport.push(where);
      }
    }
    expect(checked, 'no guards were evaluated — the evaluator is broken').toBeGreaterThan(300);
    expect(
      neverFires,
      '⛔ these guards NEVER fire: running the script directly does NOTHING and exits 0.\n' +
      'A renamed file with a hardcoded-basename guard looks exactly like this.\n' +
      neverFires.join('\n'),
    ).toEqual([]);
    expect(
      firesOnImport,
      '⚠ these guards fire on import too, so they do not guard anything:\n' + firesOnImport.join('\n'),
    ).toEqual([]);
  });
});

describe('the guard form itself behaves, proven by running it', () => {
  // A fixture, not a real loader: this can assert the DIRECT-RUN half without a
  // database and without writing anything. A static test cannot tell the
  // difference between a guard that selects and one that never fires.
  const DIR = path.join(ROOT, 'node_modules', '.tmp-entry-guard');
  const FIXTURE = path.join(DIR, 'fixture.mjs');
  const IMPORTER = path.join(DIR, 'importer.mjs');

  function write() {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(FIXTURE, [
      'export function main() { console.log("MAIN_RAN"); }',
      'const isMain = process.argv[1] && import.meta.filename === process.argv[1];',
      'if (isMain) main();',
      '',
    ].join('\n'));
    writeFileSync(IMPORTER, 'await import("./fixture.mjs");\nconsole.log("IMPORT_ONLY");\n');
  }

  it('runs main() when the file is executed directly', () => {
    write();
    const out = execFileSync(process.execPath, [FIXTURE], { encoding: 'utf8', timeout: 30_000 });
    expect(out.trim(), 'the guard never fired — a direct run did nothing').toBe('MAIN_RAN');
  });

  it('runs main() when executed through a RELATIVE path', () => {
    write();
    const out = execFileSync(process.execPath, ['./fixture.mjs'], { cwd: DIR, encoding: 'utf8', timeout: 30_000 });
    expect(out.trim(), 'relative invocation broke the guard').toBe('MAIN_RAN');
  });

  it('does NOT run main() when the file is imported', () => {
    write();
    const out = execFileSync(process.execPath, [IMPORTER], { encoding: 'utf8', timeout: 30_000 });
    expect(out.trim(), 'importing the module ran main()').toBe('IMPORT_ONLY');
    rmSync(DIR, { recursive: true, force: true });
  });
});

describe('real loaders are inert on import', () => {
  /**
   * ⚠ SAFE BY CONSTRUCTION: each child gets an explicit unroutable SUPABASE_URL
   * and a dummy key. `loadEnv()` only fills a variable that is UNSET, so these
   * win over .env, and every one of these scripts talks to the database before
   * it could write anything — so an unguarded one fails against 127.0.0.1:1
   * rather than touching production.
   *
   * These three cover the three shapes the fleet actually uses: `main().catch()`,
   * top-level `await main()`, and an imported `run(config)` driver.
   */
  const SAMPLE = [
    './scripts/loadCountyBudget.js',        // main().catch(...) — the 217-file majority
    './scripts/captureFrozenSnapshot.mjs',  // top-level `await main();`
    './scripts/processAsheville.js',        // imported `run(config)` driver
  ];

  for (const rel of SAMPLE) {
    it(`${rel} produces no output when imported`, () => {
      const out = execFileSync(
        process.execPath,
        ['-e', `import('${rel}').then(() => console.log('IMPORT_ONLY'), e => { console.log('IMPORT_ONLY'); })`],
        {
          cwd: ROOT, encoding: 'utf8', timeout: 90_000,
          env: {
            ...process.env,
            SUPABASE_URL: 'http://127.0.0.1:1',
            SUPABASE_SERVICE_KEY: 'not-a-real-key',
            SUPABASE_SERVICE_ROLE_KEY: 'not-a-real-key',
          },
        },
      );
      expect(out.trim(), `importing ${rel} produced output — its entry point ran`).toBe('IMPORT_ONLY');
    }, 100_000);
  }
});
