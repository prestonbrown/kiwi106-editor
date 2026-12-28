// Fails when the tests outgrow the app. See "Tests" in AGENTS.md. Do not raise the limit: cut or merge weaker tests.
import { globSync, readFileSync } from 'node:fs';

const LIMIT = 0.35;

const files = globSync(['src/**/*', 'scripts/*', 'plugin/*', 'plugin/{src,test}/*', 'src-tauri/{src,tests}/**/*']).map((f) => f.replaceAll('\\', '/'));
const isTest = (f) => /\.test\.(ts|mjs)$/.test(f) || /^src-tauri\/tests\/.*\.rs$/.test(f) || f === 'plugin/test/PluginTest.cpp';
const isApp = (f) => /^(src|plugin\/src|src-tauri\/src)\/.*\.(ts|svelte|cpp|h|mm|rs)$/.test(f) && f !== 'plugin/src/Params.h';
const lines = (list) => list.reduce((n, f) => n + readFileSync(f, 'utf8').split('\n').length - 1, 0);

const tests = files.filter(isTest);
const [test, app] = [lines(tests), lines(files.filter((f) => isApp(f) && !isTest(f)))];
const most = Math.floor(app * LIMIT);
console.log(`Tests: ${test} lines, ${((test / app) * 100).toFixed(1)}% of the app's ${app}. Limit ${LIMIT * 100}%, ${most} lines.`);
if (test > most) {
  const biggest = tests.map((f) => [lines([f]), f]).sort((a, b) => b[0] - a[0]).slice(0, 5);
  console.error(`${test - most} lines too many. Cut or merge the tests that matter least. Biggest files:\n${biggest.map(([n, f]) => `  ${n} ${f}`).join('\n')}`);
  process.exit(1);
}
