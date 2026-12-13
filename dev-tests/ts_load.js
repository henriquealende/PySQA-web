// Loads a TypeScript module of the frontend under Node by bundling it with esbuild (a devDependency of the frontend since Vite 8 dropped it, so `npm ci` in frontend/ is enough).
// Only pure modules (no React, no store) can be loaded this way. Usage: const m = loadTs('utils/handoff.ts')
const path = require('path'), Module = require('module')
const root = path.resolve(__dirname, '..', 'frontend')
const esbuild = require(path.join(root, 'node_modules', 'esbuild'))

function loadTs(rel) {
  const out = esbuild.buildSync({
    entryPoints: [path.join(root, 'src', rel)], bundle: true, write: false, format: 'cjs', platform: 'node', target: 'node18', logLevel: 'silent',
  })
  const m = new Module(rel)
  m.paths = Module._nodeModulePaths(root)
  m._compile(out.outputFiles[0].text, rel)
  return m.exports
}

let fails = []
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ' ' + extra}`); if (!ok) fails.push(name) }
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol
function done() { console.log(`FAILS: ${JSON.stringify(fails)}`); process.exit(fails.length ? 1 : 0) }
module.exports = { loadTs, check, close, done }
