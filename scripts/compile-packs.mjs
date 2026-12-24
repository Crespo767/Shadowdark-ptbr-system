import fs from 'node:fs';
import path from 'node:path';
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
const PACKS_DIR = path.join(SYS_DIR, 'packs');
const SYS_ID = 'shadowdark-ptbr-system';
const ART_MAP_PATH = path.join(ROOT, 'scripts', 'monster-art-map.json');

const ULISS_NOTES_PTBR =
  '<p><em>Criatura aracnídea bípede de oito olhos, pernas esguias e pelagem violeta.</em></p>' +
  '<p><strong>CA</strong> 12, <strong>PV</strong> 14, <strong>ATQ</strong> 2 mordidas +2 (1d6) ou 1 teia venenosa (próximo) +2, ' +
  '<strong>MV</strong> próximo (escalada), <strong>FOR</strong> +0, <strong>DES</strong> +2, <strong>CON</strong> +1, ' +
  '<strong>INT</strong> +0, <strong>SAB</strong> +0, <strong>CAR</strong> -1, <strong>AL</strong> C, <strong>NV</strong> 3</p>' +
  '<p><strong>Teia Venenosa.</strong> Um alvo fica imobilizado e sofre 1d4 de dano por rodada. [[check 12 dex]] no seu turno para se libertar.</p>';

const PREGEN_MANUAL_ITEM_NAMES = {
  'Basic|Glass Bottle': 'Garrafa de Vidro',
  'Basic|Bottle': 'Garrafa',
  'Basic|Holy Symbol': 'Símbolo Sagrado',
  'Basic|Caltrops': 'Estrepes',
  'Talent|Backstab +1 Damage Dice': 'Ataque Furtivo (+1 Dado de Dano)',
  'Talent|Learn Spell': 'Aprender Magia',
  'Talent|Spellcasting': 'Conjuração',
  'Talent|Weapon Mastery': 'Maestria em Armas',
  'Talent|Farsight (Ranged)': 'Visão Aguçada (Armas à Distância)',
  'Talent|Grit (Strength)': 'Bravura (Força)',
};

function loadMonsterArtMaps() {
  if (!fs.existsSync(ART_MAP_PATH)) return { byId: new Map(), byEn: new Map() };
  const list = JSON.parse(fs.readFileSync(ART_MAP_PATH, 'utf8'));
  return {
    byId: new Map(list.map(a => [a.id, a])),
    byEn: new Map(list.map(a => [a.enName, a])),
  };
}

function buildPregenTranslationLookup() {
  const sourcePacks = [
    'gear',
    'spells',
    'talents',
    'class-abilities',
    'conditions',
    'spell-effects',
    'classes',
  ];
  const byTypeAndOrig = new Map();
  const byOrig = new Map();

  for (const packName of sourcePacks) {
    const file = path.join(SOURCES_DIR, `${packName}.json`);
    if (!fs.existsSync(file)) continue;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [k, doc] of Object.entries(data)) {
      if (!k.startsWith('!items!') || !doc?.name) continue;
      const orig = doc.flags?.[SYS_ID]?.originalName || '';
      if (!orig) continue;
      const normType = (doc.type || '').toLowerCase();
      const normOrig = orig.trim().toLowerCase();
      const typedKey = `${normType}|${normOrig}`;
      // Prefer core-rules or shorter exact entry when duplicates exist
      const existing = byTypeAndOrig.get(typedKey);
      if (!existing || (existing.system?.source?.title !== 'core-rules' && doc.system?.source?.title === 'core-rules')) {
        byTypeAndOrig.set(typedKey, doc);
      }
      if (!byOrig.has(normOrig)) {
        byOrig.set(normOrig, doc);
      }
    }
  }
  return { byTypeAndOrig, byOrig };
}

function resolvePregenTranslation(item, lookup) {
  const origName = item.flags?.[SYS_ID]?.originalName || item.name || '';
  const type = item.type || '';
  const normType = type.toLowerCase();
  const normOrig = origName.trim().toLowerCase();

  // 1. Direct lookup by (type, originalName)
  const direct = lookup.byTypeAndOrig.get(`${normType}|${normOrig}`);
  if (direct) {
    return { name: direct.name, description: direct.system?.description, origName };
  }

  // 2. Manual exact fallback
  const manualKey = `${type}|${origName.trim()}`;
  if (PREGEN_MANUAL_ITEM_NAMES[manualKey]) {
    return { name: PREGEN_MANUAL_ITEM_NAMES[manualKey], description: undefined, origName };
  }

  // 3. Parameterized format: "Base Name (Param)"
  const m = origName.trim().match(/^(.+?)\s*\(([^()]+)\)$/);
  if (m) {
    const baseOrig = m[1].trim();
    const paramOrig = m[2].trim();

    const baseDoc =
      lookup.byTypeAndOrig.get(`${normType}|${baseOrig.toLowerCase()}`)
      || lookup.byOrig.get(baseOrig.toLowerCase());
    const basePt = baseDoc?.name || PREGEN_MANUAL_ITEM_NAMES[`${type}|${baseOrig}`];

    const paramDoc = lookup.byOrig.get(paramOrig.toLowerCase());
    const paramPt = paramDoc?.name || paramOrig;

    if (basePt) {
      return {
        name: `${basePt} (${paramPt})`,
        description: baseDoc?.system?.description,
        origName,
      };
    }
  }

  // 4. Fallback untyped lookup
  const untyped = lookup.byOrig.get(normOrig);
  if (untyped) {
    return { name: untyped.name, description: untyped.system?.description, origName };
  }

  return null;
}

function patchQuickstartPregensSource() {
  const file = path.join(SOURCES_DIR, 'quickstart-pregens.json');
  if (!fs.existsSync(file)) return;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const lookup = buildPregenTranslationLookup();

  let translated = 0;
  let alreadyDone = 0;
  let unmatched = [];

  for (const [k, doc] of Object.entries(data)) {
    if (!k.startsWith('!actors.items!')) continue;
    if (doc.flags?.[SYS_ID]?.originalName) {
      alreadyDone++;
      continue;
    }
    const tr = resolvePregenTranslation(doc, lookup);
    if (!tr) {
      unmatched.push(`${doc.type}|${doc.name}`);
      continue;
    }
    doc.flags = doc.flags || {};
    doc.flags[SYS_ID] = doc.flags[SYS_ID] || {};
    doc.flags[SYS_ID].originalName = tr.origName;
    doc.name = tr.name;
    if (typeof tr.description === 'string' && tr.description.trim() !== '') {
      doc.system = doc.system || {};
      doc.system.description = tr.description;
    }
    translated++;
  }

  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(
    `[patch] quickstart-pregens.json: ${translated} item(ns) traduzido(s), ${alreadyDone} já traduzido(s), ${unmatched.length} sem correspondência.`
  );
  if (unmatched.length > 0) {
    const uniq = [...new Set(unmatched)].sort();
    console.log(`        Não traduzidos: ${uniq.join(', ')}`);
  }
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
  patchQuickstartPregensSource();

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
