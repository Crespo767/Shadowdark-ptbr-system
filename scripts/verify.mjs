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
  } catch (err) {
    if (process.env.CLASSIC_LEVEL_PATH) {
      return require(process.env.CLASSIC_LEVEL_PATH);
    }
    throw new Error(`Não foi possível carregar classic-level. Execute "npm install" na raiz do projeto. (${err.message})`);
  }
}

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const SYS_DIR = path.join(ROOT, 'system');
const SOURCES_DIR = path.join(ROOT, 'pack-sources');
const SYS_ID = 'shadowdark-ptbr-system';

function resolveDeployDir() {
  if (process.env.FOUNDRY_DATA_DIR) {
    const p = path.join(path.resolve(process.env.FOUNDRY_DATA_DIR), 'systems', SYS_ID);
    return fs.existsSync(p) ? p : null;
  }
  const candidates = [];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'FoundryVTT', 'Data', 'systems', SYS_ID));
  }
  candidates.push(path.join(os.homedir(), 'Documents', 'FoundryVTT', 'Data', 'systems', SYS_ID));
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const DEPLOY_DIR = resolveDeployDir();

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

function checkCoreVersion(obj, packName, key) {
  if (Array.isArray(obj)) {
    obj.forEach(x => checkCoreVersion(x, packName, key));
  } else if (obj && typeof obj === 'object') {
    if (typeof obj.coreVersion === 'string') {
      const m = obj.coreVersion.match(/^(\d+)\.(\d+)/);
      if (m) {
        const maj = parseInt(m[1], 10);
        const min = parseInt(m[2], 10);
        if (maj > 13 || (maj === 13 && min > 350)) {
          errors.push(`Pack ${packName} (${key}): coreVersion ${obj.coreVersion} > 13.350`);
        }
      }
    }
    for (const v of Object.values(obj)) checkCoreVersion(v, packName, key);
  }
}

function collectNonMetaUuids(obj, out, keyName = '') {
  if (keyName === 'compendiumSource' || keyName === 'sourceId') return;
  if (typeof obj === 'string') {
    const matches = obj.match(/Compendium\.shadowdark-ptbr-system\.[a-z0-9-]+\.[A-Za-z0-9.]+/g);
    if (matches) {
      for (const m of matches) out.push(m);
    }
  } else if (Array.isArray(obj)) {
    for (const v of obj) collectNonMetaUuids(v, out, keyName);
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) collectNonMetaUuids(v, out, k);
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
    check(
      !systemJson.background || systemJson.background === `systems/${SYS_ID}/assets/ui/setup-background.webp`,
      `system.json background inesperado: ${systemJson.background}`
    );
    check(systemJson.manifest !== '', 'system.json contém manifest vazio ""');
    check(systemJson.download !== '', 'system.json contém download vazio ""');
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
    if (relPath.endsWith('/') || relPath.includes('${')) continue;
    const diskPath = path.join(SYS_DIR, relPath);
    if (!fs.existsSync(diskPath)) {
      errors.push(`Caminho referenciado não existe no disco: ${ref}`);
      missingPaths++;
    }
  }
  console.log(`[3] Varredura de referências (${textFiles.length} arquivos, ${referencedPaths.size} paths verificados, ${missingPaths} ausentes).`);

  // 4. Syntax check all .mjs and .js files + strict ES-module relative import check
  const jsFiles = allSysFiles.filter(f => /\.(mjs|js)$/.test(f));
  let syntaxErrors = 0;
  let importErrors = 0;
  const importRx = /\b(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["'](\.[^"']+)["']/g;
  for (const f of jsFiles) {
    try {
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    } catch (e) {
      errors.push(`Erro de sintaxe em ${path.relative(SYS_DIR, f)}: ${e.stderr?.toString() || e.message}`);
      syntaxErrors++;
    }
    const txt = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = importRx.exec(txt)) !== null) {
      const spec = m[1];
      if (!/\.(mjs|js)$/.test(spec)) {
        errors.push(`Import relativo sem extensão .mjs/.js em ${path.relative(SYS_DIR, f)}: "${spec}"`);
        importErrors++;
        continue;
      }
      const target = path.resolve(path.dirname(f), spec);
      if (!fs.existsSync(target)) {
        errors.push(`Arquivo importado não existe em ${path.relative(SYS_DIR, f)}: "${spec}"`);
        importErrors++;
      }
    }
  }
  console.log(`[4] Checagem JS (${jsFiles.length} arquivos, ${syntaxErrors} erros de sintaxe, ${importErrors} erros de import).`);

  // 5. Verify all 21 packs in system/packs vs pack-sources/*.json (and deploy folder if present)
  console.log('\n[5] Verificação dos 21 compêndios (system/packs vs pack-sources vs deploy):');
  if (DEPLOY_DIR) {
    console.log(`    Deploy local detectado em: ${DEPLOY_DIR}`);
  } else {
    console.log('    Deploy local: não encontrado (verificação local de deploy ignorada).');
  }
  console.log('    Pack                    | JSON  | Build | Deploy | Traduzidos (origName) | Restritos/Residuais');
  console.log('    ------------------------+-------+-------+--------+-----------------------+--------------------');

  const packNames = systemJson ? systemJson.packs.map(p => p.name) : [];
  const validUuids = new Set();
  const validPackIds = new Set();
  const buildCache = new Map();
  const bareRx = /"shadowdark\.([a-z0-9-]+)"/g;
  const packSet = new Set(packNames);

  for (const name of packNames) {
    const srcJsonPath = path.join(SOURCES_DIR, `${name}.json`);
    const buildDir = path.join(SYS_DIR, 'packs', name);
    const depDir = DEPLOY_DIR ? path.join(DEPLOY_DIR, 'packs', name) : null;

    check(fs.existsSync(srcJsonPath), `Fonte JSON ausente em pack-sources/: ${name}.json`);
    check(fs.existsSync(buildDir), `Pack ausente em system/packs: ${name}`);
    if (!fs.existsSync(buildDir) || !fs.existsSync(srcJsonPath)) continue;

    const srcJson = JSON.parse(fs.readFileSync(srcJsonPath, 'utf8'));
    const srcCount = Object.keys(srcJson).length;
    const buildEntries = await readPackEntries(buildDir);
    let depCountStr = '  N/A ';
    if (depDir && fs.existsSync(depDir)) {
      const depEntries = await readPackEntries(depDir);
      depCountStr = String(depEntries.length).padStart(6);
      check(buildEntries.length === depEntries.length, `Pack ${name}: contagem do deploy diverge do build (${depEntries.length} vs ${buildEntries.length})`);
    }
    buildCache.set(name, buildEntries);

    check(buildEntries.length === srcCount, `Pack ${name}: contagem do build diverge do JSON (${buildEntries.length} vs ${srcCount})`);

    // Ensure 0 duplicate item names within gear and spells
    if (name === 'gear' || name === 'spells') {
      const seenNames = new Map();
      for (const [k, v] of buildEntries) {
        if (!k.startsWith('!items!')) continue;
        const nm = (v?.name || '').trim().toLowerCase();
        if (seenNames.has(nm)) {
          errors.push(`Nome duplicado em ${name}: "${v.name}" (${seenNames.get(nm)} vs ${k})`);
        } else {
          seenNames.set(nm, k);
        }
      }
    }

    let origFlagCount = 0;
    let badStrCount = 0;
    for (const [k, v] of buildEntries) {
      if (v?.flags?.[SYS_ID]?.originalName) origFlagCount++;
      const km = k.match(/^!([^!]+)!(.*)$/);
      if (km) {
        const [, col, id] = km;
        if (col === 'items') validUuids.add(`Compendium.${SYS_ID}.${name}.Item.${id}`);
        else if (col === 'actors') validUuids.add(`Compendium.${SYS_ID}.${name}.Actor.${id}`);
        else if (col === 'tables') validUuids.add(`Compendium.${SYS_ID}.${name}.RollTable.${id}`);
        else if (col === 'journal') validUuids.add(`Compendium.${SYS_ID}.${name}.JournalEntry.${id}`);
        else if (col === 'macros') validUuids.add(`Compendium.${SYS_ID}.${name}.Macro.${id}`);
        else if (col === 'adventures') validUuids.add(`Compendium.${SYS_ID}.${name}.Adventure.${id}`);
        if (!col.includes('.') && col !== 'folders') {
          validPackIds.add(`Compendium.${SYS_ID}.${name}.${id}`);
        }
      }

      checkCoreVersion(v, name, k);

      const s = JSON.stringify(v);
      let bareFound = false;
      let bm;
      while ((bm = bareRx.exec(s)) !== null) {
        if (packSet.has(bm[1])) {
          bareFound = true;
          break;
        }
      }
      if (
        bareFound ||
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
      errors.push(`Pack ${name} contém ${badStrCount} documento(s) com referência residual/bare/restrita.`);
    }

    const minOrigCounts = { monsters: 200, spells: 100, talents: 100 };
    if (minOrigCounts[name] !== undefined) {
      check(
        origFlagCount >= minOrigCounts[name],
        `Regressão de tradução detectada em ${name}: origName=${origFlagCount} (< ${minOrigCounts[name]})`
      );
    }

    console.log(
      `    ${name.padEnd(23)} | ${String(srcCount).padStart(5)} | ${String(buildEntries.length).padStart(5)} | ${depCountStr} | ${String(origFlagCount).padStart(21)} | ${badStrCount}`
    );
  }

  // 6. Validate non-metadata UUIDs across all compiled packs
  let brokenUuidCount = 0;
  for (const [name, entries] of buildCache.entries()) {
    for (const [k, v] of entries) {
      const uuids = [];
      collectNonMetaUuids(v, uuids);
      for (const u of uuids) {
        if (!validUuids.has(u) && !validPackIds.has(u)) {
          errors.push(`UUID quebrado em ${name} (${k}): ${u}`);
          brokenUuidCount++;
        }
      }
    }
  }
  console.log(`\n[6] UUIDs internos (fora de _stats.compendiumSource / sourceId): ${brokenUuidCount} quebrados.`);

  // 7. Verify monster art map integrity (if present)
  const artMapPath = path.join(ROOT, 'scripts', 'monster-art-map.json');
  if (fs.existsSync(artMapPath)) {
    const artList = JSON.parse(fs.readFileSync(artMapPath, 'utf8'));
    const monsterMap = new Map(
      (buildCache.get('monsters') || [])
        .filter(([k]) => k.startsWith('!actors!') && !k.includes('.items!'))
        .map(([k, v]) => [k.slice('!actors!'.length), v])
    );
    let artOk = 0;
    for (const entry of artList) {
      for (const field of ['portrait', 'token']) {
        const ref = entry[field];
        const rel = typeof ref === 'string' ? ref.replace(`systems/${SYS_ID}/`, '') : '';
        const disk = path.join(SYS_DIR, rel);
        check(!!ref && fs.existsSync(disk), `Arte de monstro ausente em disco (${entry.ptName} ${field}): ${ref}`);
      }
      const actorDoc = monsterMap.get(entry.id);
      check(!!actorDoc, `Monstro do monster-art-map não encontrado no pack monsters: ${entry.id} (${entry.ptName})`);
      if (actorDoc) {
        const imgOk = actorDoc.img === entry.portrait;
        const tokOk = actorDoc.prototypeToken?.texture?.src === entry.token;
        check(imgOk, `Retrato divergente no pack monsters para ${entry.ptName}: ${actorDoc.img} != ${entry.portrait}`);
        check(tokOk, `Token divergente no pack monsters para ${entry.ptName}: ${actorDoc.prototypeToken?.texture?.src} != ${entry.token}`);
        if (imgOk && tokOk) artOk++;
      }
    }
    console.log(`[7] Arte de monstros verificada: ${artOk}/${artList.length} pares mapeados corretamente.`);
  }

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
