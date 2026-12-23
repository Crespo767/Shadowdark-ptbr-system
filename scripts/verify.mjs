import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ClassicLevel } = loadClassicLevel();

function loadClassicLevel() {
  try {
    return require('classic-level');
  } catch {
    return require('C:/Users/heito/Documents/Cursed/build/cos-shadowdark/toolchain/node_modules/classic-level');
  }
}

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const SYS_DIR = path.join(ROOT, 'system');
const DEPLOY_DIR = 'C:/Users/heito/Documents/FoundryVTT/Data/systems/shadowdark-ptbr-system';
const SRC_PACKS_DIR = 'C:/Users/heito/Documents/FoundryVTT/Data/systems/shadowdark/packs';
const SYS_ID = 'shadowdark-ptbr-system';

const errors = [];
const warnings = [];

function check(cond, msg) {
  if (!cond) errors.push(msg);
}

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

function copyPackWithoutLock(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (name === 'LOCK') continue;
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (fs.statSync(s).isFile()) fs.copyFileSync(s, d);
  }
}

async function readPackEntries(packDir) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-verify-'));
  try {
    copyPackWithoutLock(packDir, tmp);
    const db = new ClassicLevel(tmp, { valueEncoding: 'json' });
    await db.open();
    const out = [];
    for await (const [k, v] of db.iterator()) out.push([k, v]);
    await db.close();
    return out;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  console.log('=== Verificação de Shadowdark-ptbr-system ===\n');

  // 1. Validate JSON files
  const jsonFiles = [
    'system.json',
    'i18n/pt-BR.json',
    'assets/mappings/map-light-sources.json',
    'assets/mappings/map-shadowdark.json',
    'assets/mappings/map-shadowdarkling.json',
  ];
  let systemJson;
  for (const rel of jsonFiles) {
    const full = path.join(SYS_DIR, rel);
    check(fs.existsSync(full), `Arquivo JSON ausente: ${rel}`);
    if (fs.existsSync(full)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
        if (rel === 'system.json') systemJson = parsed;
      } catch (e) {
        errors.push(`JSON inválido em ${rel}: ${e.message}`);
      }
    }
  }
  if (systemJson) {
    check(systemJson.id === SYS_ID, `system.json id esperado '${SYS_ID}', obtido '${systemJson.id}'`);
    check(!systemJson.background, 'system.json ainda define campo background (arte proprietária?)');
    check(systemJson.packs.length === 21, `system.json deveria ter 21 packs, tem ${systemJson.packs.length}`);
    for (const p of systemJson.packs) {
      check(p.system === SYS_ID, `Pack ${p.name} usa system='${p.system}' em vez de '${SYS_ID}'`);
    }
  }
  console.log(`[1] JSONs validados (${jsonFiles.length} arquivos).`);

  // 2. Check no restricted files exist in system/
  const allSysFiles = walkFiles(SYS_DIR).filter(f => !f.includes(`${path.sep}packs${path.sep}`));
  const forbiddenFilePatterns = [
    /JBLACK/i,
    /Old Newspaper/i,
    /old_newspaper/i,
    /arcane-library/i,
    /GM_Screen/i,
    /title_left/i,
    /title_right/i,
    /cowled_token/i,
    /assets[\\/]quickstart/i,
    /assets[\\/]artwork/i,
    /assets[\\/]logo/i,
    /assets[\\/]scenes/i,
    /assets[\\/]tokens/i,
    /shadowdark-compiled/i,
    /shadowdice/i,
  ];
  let forbiddenFiles = 0;
  for (const f of allSysFiles) {
    const rel = path.relative(SYS_DIR, f);
    for (const rx of forbiddenFilePatterns) {
      if (rx.test(rel)) {
        errors.push(`Arquivo restrito/indevido presente em system/: ${rel}`);
        forbiddenFiles++;
      }
    }
  }
  console.log(`[2] Arquivos restritos em system/: ${forbiddenFiles} encontrados.`);

  // 3. Scan text files for stale references & broken system paths
  const textFiles = allSysFiles.filter(f => /\.(mjs|js|hbs|css|json)$/.test(f));
  const forbiddenContentPatterns = [
    { name: 'systems/shadowdark/', rx: /systems\/shadowdark\//g },
    { name: 'Compendium.shadowdark.', rx: /Compendium\.shadowdark\./g },
    { name: 'system.shadowdark socket', rx: /["']system\.shadowdark["']/g },
    { name: 'modules/shadowdark-rpg-fr', rx: /modules\/shadowdark-rpg-fr/g },
    { name: 'modules/shadowdark-rpg-br', rx: /modules\/shadowdark-rpg-br/g },
    { name: 'JSL Blackletter', rx: /JSL Blackletter/gi },
    { name: 'Old Newspaper Font', rx: /Old Newspaper Font/gi },
    { name: 'arcane-library-logo', rx: /arcane-library-logo/gi },
    { name: 'cowled_token', rx: /cowled_token/gi },
    { name: 'title_left/right.png', rx: /title_(?:left|right)\.png/gi },
    { name: 'GM_Screen', rx: /GM_Screen/gi },
  ];

  const referencedPaths = new Set();
  for (const f of textFiles) {
    const rel = path.relative(SYS_DIR, f);
    const content = fs.readFileSync(f, 'utf8');
    for (const pat of forbiddenContentPatterns) {
      const m = content.match(pat.rx);
      if (m) errors.push(`Referência proibida/residual (${pat.name}) em ${rel}: ${m.length}x`);
    }
    const refMatches = content.match(/systems\/shadowdark-ptbr-system\/[A-Za-z0-9_./-]+/g) || [];
    for (const ref of refMatches) referencedPaths.add(ref);
  }

  let missingPaths = 0;
  for (const ref of referencedPaths) {
    const relPath = ref.replace(`systems/${SYS_ID}/`, '');
    // Skip dynamic template literal trailing slashes if any
    if (relPath.endsWith('/') || relPath.includes('${')) continue;
    const diskPath = path.join(SYS_DIR, relPath);
    if (!fs.existsSync(diskPath)) {
      errors.push(`Caminho referenciado não existe no disco: ${ref}`);
      missingPaths++;
    }
  }
  console.log(`[3] Varredura de referências (${textFiles.length} arquivos, ${referencedPaths.size} paths verificados, ${missingPaths} ausentes).`);

  // 4. Syntax check all .mjs and .js files with node --check
  const jsFiles = allSysFiles.filter(f => /\.(mjs|js)$/.test(f));
  let syntaxErrors = 0;
  for (const f of jsFiles) {
    try {
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    } catch (e) {
      errors.push(`Erro de sintaxe em ${path.relative(SYS_DIR, f)}: ${e.stderr?.toString() || e.message}`);
      syntaxErrors++;
    }
  }
  console.log(`[4] Checagem de sintaxe JS (${jsFiles.length} arquivos, ${syntaxErrors} erros).`);

  // 5. Verify all 21 packs in system/packs AND deploy folder
  console.log('\n[5] Verificação dos 21 compêndios (system/packs vs fonte vs deploy):');
  console.log('    Pack                    | Fonte | Build | Deploy | Traduzidos (origName) | Restritos/Residuais');
  console.log('    ------------------------+-------+-------+--------+-----------------------+--------------------');

  const packNames = systemJson ? systemJson.packs.map(p => p.name) : [];
  for (const name of packNames) {
    const srcDir = path.join(SRC_PACKS_DIR, name);
    const buildDir = path.join(SYS_DIR, 'packs', name);
    const depDir = path.join(DEPLOY_DIR, 'packs', name);

    check(fs.existsSync(buildDir), `Pack ausente em system/packs: ${name}`);
    check(fs.existsSync(depDir), `Pack ausente no deploy: ${name}`);
    if (!fs.existsSync(buildDir)) continue;

    const srcEntries = await readPackEntries(srcDir);
    const buildEntries = await readPackEntries(buildDir);
    const depEntries = fs.existsSync(depDir) ? await readPackEntries(depDir) : [];

    check(srcEntries.length === buildEntries.length, `Pack ${name}: contagem diverge da fonte (${buildEntries.length} vs ${srcEntries.length})`);
    if (fs.existsSync(depDir)) {
      check(buildEntries.length === depEntries.length, `Pack ${name}: contagem do deploy diverge do build (${depEntries.length} vs ${buildEntries.length})`);
    }

    let origFlagCount = 0;
    let badStrCount = 0;
    for (const [, v] of buildEntries) {
      if (v?.flags?.[SYS_ID]?.originalName) origFlagCount++;
      const s = JSON.stringify(v);
      if (
        s.includes('Compendium.shadowdark.') ||
        s.includes('systems/shadowdark/') ||
        s.includes('modules/shadowdark-rpg-fr') ||
        s.includes('modules/shadowdark-rpg-br') ||
        s.includes('cowled_token') ||
        s.includes('arcane-library-logo') ||
        s.includes('assets/quickstart/')
      ) {
        badStrCount++;
      }
    }
    if (badStrCount > 0) {
      errors.push(`Pack ${name} contém ${badStrCount} documento(s) com referência residual/restrita.`);
    }

    console.log(
      `    ${name.padEnd(23)} | ${String(srcEntries.length).padStart(5)} | ${String(buildEntries.length).padStart(5)} | ${String(depEntries.length).padStart(6)} | ${String(origFlagCount).padStart(21)} | ${badStrCount}`
    );
  }

  // 6. Verify deploy folder matches system.json
  check(fs.existsSync(path.join(DEPLOY_DIR, 'system.json')), 'system.json ausente no deploy do Foundry.');

  console.log('\n=== Resumo ===');
  if (warnings.length > 0) {
    console.log(`Avisos (${warnings.length}):`);
    for (const w of warnings) console.log('  [AVISO]', w);
  }
  if (errors.length > 0) {
    console.error(`FALHAS (${errors.length}):`);
    for (const e of errors) console.error('  [ERRO]', e);
    process.exit(1);
  }
  console.log('TUDO OK! 0 erros encontrados.');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
