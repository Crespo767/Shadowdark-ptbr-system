import fs from 'node:fs';
import path from 'node:path';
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
const SOURCES_DIR = path.join(ROOT, 'pack-sources');
const PACKS_DIR = path.join(SYS_DIR, 'packs');
const SYS_ID = 'shadowdark-ptbr-system';
const ART_MAP_PATH = path.join(ROOT, 'scripts', 'monster-art-map.json');

const ULISS_NOTES_PTBR =
  '<p><em>Criatura aracnídea bípede de oito olhos, pernas esguias e pelagem violeta.</em></p>' +
  '<p><strong>CA</strong> 12, <strong>PV</strong> 14, <strong>ATQ</strong> 2 mordidas +2 (1d6) ou 1 teia venenosa (próximo) +2, ' +
  '<strong>MV</strong> próximo (escalada), <strong>FOR</strong> +0, <strong>DES</strong> +2, <strong>CON</strong> +1, ' +
  '<strong>INT</strong> +0, <strong>SAB</strong> +0, <strong>CAR</strong> -1, <strong>AL</strong> C, <strong>NV</strong> 3</p>' +
  '<p><strong>Teia Venenosa.</strong> Um alvo fica imobilizado e sofre 1d4 de dano por rodada. [[check 12 dex]] no seu turno para se libertar.</p>';

function loadMonsterArtMaps() {
  if (!fs.existsSync(ART_MAP_PATH)) return { byId: new Map(), byEn: new Map() };
  const list = JSON.parse(fs.readFileSync(ART_MAP_PATH, 'utf8'));
  return {
    byId: new Map(list.map(a => [a.id, a])),
    byEn: new Map(list.map(a => [a.enName, a])),
  };
}

function patchMonstersSource(byId) {
  const file = path.join(SOURCES_DIR, 'monsters.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  let updated = 0;
  let cleared = 0;
  for (const [k, doc] of Object.entries(data)) {
    if (!k.startsWith('!actors!') || k.includes('.items!')) continue;
    const id = k.slice('!actors!'.length);
    const art = byId.get(id);
    if (art) {
      doc.img = art.portrait;
      doc.prototypeToken = doc.prototypeToken || {};
      doc.prototypeToken.texture = doc.prototypeToken.texture || {};
      doc.prototypeToken.texture.src = art.token;
      updated++;
    } else if (
      (typeof doc.img === 'string' && doc.img.includes('assets/monsters/')) ||
      (typeof doc.prototypeToken?.texture?.src === 'string' && doc.prototypeToken.texture.src.includes('assets/monsters/'))
    ) {
      doc.img = 'icons/svg/mystery-man.svg';
      if (doc.prototypeToken?.texture) doc.prototypeToken.texture.src = '';
      cleared++;
    }
  }
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`[patch] monsters.json: ${updated}/${byId.size} monstros atualizados com arte, ${cleared} resetado(s).`);
}

function patchQuickstartAdventuresSource(byEn) {
  const file = path.join(SOURCES_DIR, 'quickstart-adventures.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  let artUpdated = 0;
  let artCleared = 0;
  let ulissFixed = 0;
  for (const [k, doc] of Object.entries(data)) {
    if (!k.startsWith('!adventures!') || !Array.isArray(doc.actors)) continue;
    for (const actor of doc.actors) {
      const orig = actor.flags?.[SYS_ID]?.originalName || actor.name;
      if (byEn.has(orig)) {
        const art = byEn.get(orig);
        actor.img = art.portrait;
        actor.prototypeToken = actor.prototypeToken || {};
        actor.prototypeToken.texture = actor.prototypeToken.texture || {};
        actor.prototypeToken.texture.src = art.token;
        artUpdated++;
      } else if (
        (typeof actor.img === 'string' && actor.img.includes('assets/monsters/')) ||
        (typeof actor.prototypeToken?.texture?.src === 'string' && actor.prototypeToken.texture.src.includes('assets/monsters/'))
      ) {
        actor.img = 'icons/svg/mystery-man.svg';
        if (actor.prototypeToken?.texture) actor.prototypeToken.texture.src = '';
        artCleared++;
      }
      if (orig === 'Uliss' || actor.name === 'Uliss') {
        if (!actor.system) actor.system = {};
        actor.system.notes = ULISS_NOTES_PTBR;
        ulissFixed++;
      }
    }
  }
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`[patch] quickstart-adventures.json: ${artUpdated} ator(es) com arte, ${artCleared} resetado(s), Uliss corrigido (${ulissFixed}).`);
}

async function compilePack(packName) {
  const srcPath = path.join(SOURCES_DIR, `${packName}.json`);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Fonte JSON ausente: ${srcPath}`);
  }
  const data = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
  const entries = Object.entries(data);

  const outDir = path.join(PACKS_DIR, packName);
  if (fs.existsSync(outDir)) {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  fs.mkdirSync(outDir, { recursive: true });

  const db = new ClassicLevel(outDir, { valueEncoding: 'json' });
  await db.open();
  const batch = db.batch();
  for (const [k, v] of entries) batch.put(k, v);
  await batch.write();
  await db.close();
  return entries.length;
}

async function main() {
  const systemJson = JSON.parse(fs.readFileSync(path.join(SYS_DIR, 'system.json'), 'utf8'));
  const packNames = systemJson.packs.map(p => p.name);
  const { byId, byEn } = loadMonsterArtMaps();

  patchMonstersSource(byId);
  patchQuickstartAdventuresSource(byEn);

  console.log(`\nCompilando ${packNames.length} compêndios autônomos a partir de pack-sources/*.json...`);
  for (const name of packNames) {
    const count = await compilePack(name);
    console.log(`  [OK] ${name.padEnd(23)} ${String(count).padStart(4)} entradas`);
  }
  console.log('\nCompilação autônoma concluída!');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
