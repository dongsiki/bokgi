import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const docs = path.join(root, 'docs');

function stripModuleSyntax(code, exportNames) {
  let out = code;
  // Remove single or multiline import statements
  out = out.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  // Convert `export { ... }` at end if any (chess.mjs has `export { ... }`)
  out = out.replace(/^\s*export\s*\{[\s\S]*?\};?\s*$/gm, '');
  // Convert `export const|let|var|function|async function|class` -> remove `export `
  out = out.replace(/^export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, '');
  return out + `\nreturn { ${exportNames.join(', ')} };\n`;
}

async function build() {
  const chessSrc = await fs.readFile(path.join(docs, 'vendor', 'chess.mjs'), 'utf8');
  const srsSrc = await fs.readFile(path.join(docs, 'srs.mjs'), 'utf8');
  const dataSrc = await fs.readFile(path.join(docs, 'data.mjs'), 'utf8');
  const boardSrc = await fs.readFile(path.join(docs, 'board.mjs'), 'utf8');
  const storeSrc = await fs.readFile(path.join(docs, 'store.mjs'), 'utf8');
  const analyzerSrc = await fs.readFile(path.join(docs, 'analyzer.mjs'), 'utf8');
  const appSrc = await fs.readFile(path.join(docs, 'app.mjs'), 'utf8');

  const chessMod = stripModuleSyntax(chessSrc, ['Chess']);
  const srsMod = stripModuleSyntax(srsSrc, [
    'STORAGE_KEY', 'dailyStreak', 'dayKey', 'decodeBackup', 'emptyProgress',
    'isDue', 'loadProgress', 'mergeProgress', 'recordAttempt', 'saveProgress', 'shiftCalendarDay',
  ]);
  const dataMod = stripModuleSyntax(dataSrc, [
    'PHASES', 'MOTIFS', 'TIME_CLASSES', 'analyticsFor', 'lossLabel',
    'mateEvaluation', 'networkLink', 'openingFromPgn', 'openingLabel', 'previewGames',
  ]);
  const boardMod = stripModuleSyntax(boardSrc, ['Board', 'PIECE_NAMES']);
  const storeMod = stripModuleSyntax(storeSrc, [
    'deleteProfile', 'getActiveProfileName', 'listProfiles', 'loadProfile', 'saveProfile', 'setActiveProfileName',
  ]);
  const analyzerMod = stripModuleSyntax(analyzerSrc, [
    'analyzeUserInBrowser', 'canRunBrowserWasm', 'summarizeDataset',
  ]);
  const appBody = appSrc.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');

  const bundle = `/* Auto-generated classic script bundle for direct file:// and HTTP use */\n(function () {\n'use strict';\n` +
    `const __mod_chess = (function () {\n${chessMod}\n})();\n` +
    `const { Chess } = __mod_chess;\n` +
    `const __mod_srs = (function () {\n${srsMod}\n})();\n` +
    `const { STORAGE_KEY, dailyStreak, dayKey, decodeBackup, emptyProgress, isDue, loadProgress, mergeProgress, recordAttempt, saveProgress, shiftCalendarDay } = __mod_srs;\n` +
    `const __mod_data = (function () {\n${dataMod}\n})();\n` +
    `const { PHASES, MOTIFS, TIME_CLASSES, analyticsFor, lossLabel, mateEvaluation, networkLink, openingFromPgn, openingLabel, previewGames } = __mod_data;\n` +
    `const __mod_board = (function () {\n${boardMod}\n})();\n` +
    `const { Board, PIECE_NAMES } = __mod_board;\n` +
    `const __mod_store = (function () {\n${storeMod}\n})();\n` +
    `const { deleteProfile, getActiveProfileName, listProfiles, loadProfile, saveProfile, setActiveProfileName } = __mod_store;\n` +
    `const __mod_analyzer = (function () {\n${analyzerMod}\n})();\n` +
    `const { analyzeUserInBrowser, canRunBrowserWasm, summarizeDataset } = __mod_analyzer;\n` +
    `(function () {\n${appBody}\n})();\n` +
    `})();\n`;

  await fs.writeFile(path.join(docs, 'app.bundle.js'), bundle, 'utf8');

  const puzzles = JSON.parse(await fs.readFile(path.join(docs, 'data', 'puzzles.json'), 'utf8'));
  const stats = JSON.parse(await fs.readFile(path.join(docs, 'data', 'stats.json'), 'utf8'));
  const inlineJs = `window.__INLINE_DATASET__ = ${JSON.stringify({ puzzles, stats })};\n`;
  await fs.writeFile(path.join(docs, 'data', 'puzzles-inline.js'), inlineJs, 'utf8');

  console.log(`Built docs/app.bundle.js (${bundle.length} bytes) and docs/data/puzzles-inline.js (${inlineJs.length} bytes)`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
