import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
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
const SRC_PACKS_DIR = 'C:/Users/heito/Documents/FoundryVTT/Data/systems/shadowdark/packs';
const TR_DIR = 'C:/Users/heito/Documents/FoundryVTT/Data/modules/shadowdark-rpg-br/compendium/pt-BR';
const OUT_SOURCES_DIR = path.join(ROOT, 'pack-sources');
const OUT_PACKS_DIR = path.join(ROOT, 'system', 'packs');

// Process rollable-tables LAST so document-linked table results resolve translated PT-BR names
const PACKS = [
  'ancestries',
  'backgrounds',
  'class-abilities',
  'classes',
  'conditions',
  'documentation',
  'gear',
  'languages',
  'macros',
  'magic-items',
  'monsters',
  'patrons-and-deities',
  'properties',
  'quickstart-adventures',
  'quickstart-guides',
  'quickstart-pregens',
  'solodark-journals',
  'spell-effects',
  'spells',
  'talents',
  'rollable-tables',
];

const PACK_SET = new Set(PACKS);
const SYS_ID = 'shadowdark-ptbr-system';
const MYSTERY_ICON = 'icons/svg/mystery-man.svg';

const MONSTER_ITEM_FALLBACKS = {
  'Shortbow (Ambush)': 'Arco Curto (Emboscada)',
  'Club (Ambush)': 'Clava (Emboscada)',
  'Deathtouch (Spell)': 'Toque da Morte (Magia)',
  'Deathtouch (WIS Spell)': 'Toque da Morte (Magia de SAB)',
  'Healing Touch (WIS Spell)': 'Toque Curativo (Magia de SAB)',
};

const EFFECT_NAME_FALLBACKS = {
  'AC Bonus': 'Bônus de CA',
  'Attack Roll Bonus': 'Bônus em Jogada de Ataque',
  'Attack Damage Bonus': 'Bônus de Dano de Ataque',
  'Melee Attack Roll Bonus': 'Bônus em Ataque Corpo a Corpo',
  'Weapon Mastery': 'Maestria em Armas',
};

const TABLE_TEXT_FALLBACKS = {
  'Choose 1': 'Escolha 1',
  'or +2 points to distribute to stats': 'ou +2 pontos para distribuir entre atributos',
  'Roll a Patron Boon from any patron; an unexplained gift': 'Role uma Dádiva Patronal de qualquer patrono; um presente inexplicável',
};

const COLLECTION_TO_DOC_TYPE = {
  items: 'Item',
  actors: 'Actor',
  tables: 'RollTable',
  journal: 'JournalEntry',
  macros: 'Macro',
  adventures: 'Adventure',
};

function setOriginalName(doc, origName) {
  if (!doc || typeof doc !== 'object' || !origName) return;
  if (!doc.flags || typeof doc.flags !== 'object') doc.flags = {};
  if (!doc.flags[SYS_ID] || typeof doc.flags[SYS_ID] !== 'object') doc.flags[SYS_ID] = {};
  doc.flags[SYS_ID].originalName = origName;
}

function fixTableName(name) {
  if (typeof name !== 'string') return name;
  return name.replace(/^Nomes e Personagem:/i, 'Nomes de Personagem:');
}

function isRestrictedImagePath(str) {
  return (
    str.includes('systems/shadowdark/assets/tokens/') ||
    str.includes('systems/shadowdark/assets/quickstart/') ||
    str.includes('systems/shadowdark/assets/logo/') ||
    str.includes('systems/shadowdark/assets/artwork/') ||
    str.includes('systems/shadowdark/assets/scenes/') ||
    str.includes('modules/shadowdark-rpg-fr/') ||
    str.includes('modules/shadowdark-rpg-br/')
  );
}

function shouldBlankInsteadOfIcon(fieldKey) {
  if (!fieldKey) return false;
  return /^(src|foreground|thumb|background)$/i.test(fieldKey);
}

function sanitizeValue(val, fieldKey = '') {
  if (typeof val === 'string') {
    let s = val;

    // Normalize bare documentCollection references like "shadowdark.talents"
    if (s.startsWith('shadowdark.')) {
      const rest = s.slice('shadowdark.'.length);
      if (PACK_SET.has(rest)) {
        return `${SYS_ID}.${rest}`;
      }
    }

    // Normalize Foundry coreVersion >= 13.351 down to 13.350 so v13.350 won't fail migration
    if (fieldKey === 'coreVersion') {
      const m = s.match(/^(\d+)\.(\d+)/);
      if (m) {
        const maj = parseInt(m[1], 10);
        const min = parseInt(m[2], 10);
        if (maj > 13 || (maj === 13 && min > 350)) {
          return '13.350';
        }
      }
    }

    s = s.replaceAll('Compendium.shadowdark.', `Compendium.${SYS_ID}.`);
    s = s.replaceAll('"system.shadowdark"', `"system.${SYS_ID}"`);

    // Exact restricted asset replacements
    if (isRestrictedImagePath(s)) {
      if (s.trim().startsWith('<') || s.includes('src="') || s.includes("src='")) {
        s = s.replace(
          /(?:systems\/shadowdark\/assets\/(?:tokens|quickstart|logo|artwork|scenes)\/|modules\/shadowdark-rpg-(?:fr|br)\/)[^"'\s)]+/g,
          MYSTERY_ICON
        );
      } else {
        return shouldBlankInsteadOfIcon(fieldKey) ? '' : MYSTERY_ICON;
      }
    }

    s = s.replaceAll('systems/shadowdark/', `systems/${SYS_ID}/`);
    return s;
  }

  if (Array.isArray(val)) {
    return val.map(v => sanitizeValue(v, fieldKey));
  }

  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === 'background' && v && typeof v === 'object' && typeof v.src === 'string' && isRestrictedImagePath(v.src)) {
        out[k] = { ...v, src: '' };
      } else {
        out[k] = sanitizeValue(v, k);
      }
    }
    return out;
  }

  return val;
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

async function readAllEntries(packDir) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-build-'));
  try {
    copyPackWithoutLock(packDir, tmpDir);
    const db = new ClassicLevel(tmpDir, { valueEncoding: 'json' });
    await db.open();
    const entries = [];
    for await (const [k, v] of db.iterator()) {
      entries.push([k, v]);
    }
    await db.close();
    return entries;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function loadTranslation(packName) {
  const file = path.join(TR_DIR, `shadowdark.${packName}.json`);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function applyResultTranslation(resultDoc, trResult, linkedPtName, isMultiDocSameRange) {
  let changed = false;
  const trText = typeof trResult === 'string' ? trResult : trResult?.description;
  const hasDocLink =
    resultDoc.type === 'document' ||
    resultDoc.type === 2 ||
    !!resultDoc.documentUuid ||
    (!!resultDoc.documentCollection && !!resultDoc.documentId);

  if (hasDocLink && linkedPtName) {
    if ('name' in resultDoc) {
      resultDoc.name = linkedPtName;
      changed = true;
    }
    if ('text' in resultDoc) {
      resultDoc.text = linkedPtName;
      changed = true;
    }
    if (typeof trText === 'string' && 'description' in resultDoc) {
      resultDoc.description = trText;
      changed = true;
    } else if (isMultiDocSameRange && 'description' in resultDoc) {
      resultDoc.description = linkedPtName;
      changed = true;
    }
    return changed;
  }

  if (typeof trText === 'string') {
    if ('description' in resultDoc) resultDoc.description = trText;
    if ('text' in resultDoc) resultDoc.text = trText;
    if ('name' in resultDoc && !hasDocLink) resultDoc.name = trText;
    if (!('description' in resultDoc) && !('text' in resultDoc) && !('name' in resultDoc)) {
      resultDoc.text = trText;
    }
    return true;
  }

  // Fallback for recurring plain text strings in talent/boon tables
  for (const field of ['description', 'text', 'name']) {
    if (typeof resultDoc[field] === 'string' && TABLE_TEXT_FALLBACKS[resultDoc[field].trim()]) {
      resultDoc[field] = TABLE_TEXT_FALLBACKS[resultDoc[field].trim()];
      changed = true;
    }
  }
  return changed;
}

function translateTableResultsArr(resultsArr, trResultsMap) {
  if (!Array.isArray(resultsArr) || !trResultsMap) return 0;
  let count = 0;
  for (const r of resultsArr) {
    const rangeKey = Array.isArray(r.range) ? `${r.range[0]}-${r.range[1]}` : null;
    const tr = (rangeKey && trResultsMap[rangeKey]) || trResultsMap[r.text] || trResultsMap[r.description] || trResultsMap[r.name];
    if (applyResultTranslation(r, tr, null, false)) count++;
  }
  return count;
}

function translateAdventureDoc(adv, entry) {
  if (!entry) return;
  setOriginalName(adv, adv.name);
  if (entry.name) adv.name = entry.name;
  if (entry.description) adv.description = entry.description;
  if (entry.caption) adv.caption = entry.caption;

  if (Array.isArray(adv.folders) && entry.folders) {
    for (const f of adv.folders) {
      if (entry.folders[f.name]) {
        setOriginalName(f, f.name);
        f.name = entry.folders[f.name];
      }
    }
  }

  if (Array.isArray(adv.scenes) && entry.scenes) {
    for (const scene of adv.scenes) {
      const tr = entry.scenes[scene.name];
      if (!tr) continue;
      setOriginalName(scene, scene.name);
      if (tr.name) scene.name = tr.name;
      if (tr.navName) scene.navName = tr.navName;
      if (tr.backgroundColor) scene.backgroundColor = tr.backgroundColor;
      if (tr.drawings && Array.isArray(scene.drawings)) {
        for (const dr of scene.drawings) {
          if (dr.text && tr.drawings[dr.text]) dr.text = tr.drawings[dr.text];
        }
      }
      if (tr.notes && Array.isArray(scene.notes)) {
        for (const note of scene.notes) {
          if (note.text && tr.notes[note.text]) note.text = tr.notes[note.text];
        }
      }
      if (scene.background && typeof scene.background.src === 'string' && isRestrictedImagePath(scene.background.src)) {
        scene.background.src = '';
      }
      if (typeof scene.foreground === 'string' && isRestrictedImagePath(scene.foreground)) {
        scene.foreground = '';
      }
      if (typeof scene.thumb === 'string' && isRestrictedImagePath(scene.thumb)) {
        scene.thumb = '';
      }
    }
  }

  if (Array.isArray(adv.actors) && entry.actors) {
    for (const actor of adv.actors) {
      const tr = entry.actors[actor.name];
      if (!tr) continue;
      setOriginalName(actor, actor.name);
      if (tr.name) actor.name = tr.name;
      if (tr.tokenName && actor.prototypeToken) actor.prototypeToken.name = tr.tokenName;
      if (tr.notes !== undefined && actor.system) actor.system.notes = tr.notes;
      if (tr.moveNote !== undefined && actor.system) actor.system.moveNote = tr.moveNote;
      if (tr.items && Array.isArray(actor.items)) {
        for (const item of actor.items) {
          const itemTr = tr.items[item.name];
          if (!itemTr) continue;
          setOriginalName(item, item.name);
          if (itemTr.name) item.name = itemTr.name;
          if (itemTr.description !== undefined && item.system) item.system.description = itemTr.description;
          if (itemTr.special !== undefined && item.system?.damage) item.system.damage.special = itemTr.special;
        }
      }
    }
  }

  if (Array.isArray(adv.items) && entry.items) {
    for (const item of adv.items) {
      const tr = entry.items[item.name];
      if (!tr) continue;
      setOriginalName(item, item.name);
      if (tr.name) item.name = tr.name;
      if (tr.description !== undefined && item.system) item.system.description = tr.description;
    }
  }

  if (Array.isArray(adv.tables) && entry.tables) {
    for (const table of adv.tables) {
      const tr = entry.tables[table.name];
      if (!tr) continue;
      setOriginalName(table, table.name);
      if (tr.name) table.name = tr.name;
      if (tr.description !== undefined) table.description = tr.description;
      if (tr.results) translateTableResultsArr(table.results, tr.results);
    }
  }

  const journalArr = Array.isArray(adv.journal) ? adv.journal : Array.isArray(adv.journals) ? adv.journals : null;
  if (journalArr && entry.journals) {
    for (const j of journalArr) {
      const tr = entry.journals[j.name];
      if (!tr) continue;
      setOriginalName(j, j.name);
      if (tr.name) j.name = tr.name;
      if (tr.pages && Array.isArray(j.pages)) {
        for (const page of j.pages) {
          const pTr = tr.pages[page.name];
          if (!pTr) continue;
          setOriginalName(page, page.name);
          if (pTr.name) page.name = pTr.name;
          if (pTr.text !== undefined) {
            if (!page.text) page.text = {};
            page.text.content = pTr.text;
          }
        }
      }
    }
  }

  if (Array.isArray(adv.macros) && entry.macros) {
    for (const macro of adv.macros) {
      const tr = entry.macros[macro.name];
      if (!tr) continue;
      setOriginalName(macro, macro.name);
      if (tr.name) macro.name = tr.name;
      if (tr.command !== undefined) macro.command = tr.command;
    }
  }
}

function getKeyParts(key) {
  const m = key.match(/^!([^!]+)!(.*)$/);
  if (!m) return null;
  const collection = m[1];
  const idPart = m[2];
  const dotIdx = idPart.indexOf('.');
  return {
    collection,
    idPart,
    parentId: dotIdx === -1 ? idPart : idPart.slice(0, dotIdx),
    docId: dotIdx === -1 ? idPart : idPart.slice(dotIdx + 1),
  };
}

async function processPack(packName, uuidToPtName, colIdToPtName) {
  const srcDir = path.join(SRC_PACKS_DIR, packName);
  const rawEntries = await readAllEntries(srcDir);
  const tr = loadTranslation(packName);

  const parentOrigNames = new Map();
  // Pre-count results per (parentId, rangeKey) for rollable-tables
  const rangeCounts = new Map();
  for (const [k, v] of rawEntries) {
    const parts = getKeyParts(k);
    if (!parts) continue;
    if (!parts.collection.includes('.') && parts.collection !== 'folders') {
      parentOrigNames.set(parts.parentId, v?.name);
    }
    if (parts.collection === 'tables.results' && Array.isArray(v?.range)) {
      const rk = `${parts.parentId}:${v.range[0]}-${v.range[1]}`;
      rangeCounts.set(rk, (rangeCounts.get(rk) || 0) + 1);
    }
  }

  let topTotal = 0;
  let topTranslated = 0;
  let subTotal = 0;
  let subTranslated = 0;
  let foldersTotal = 0;
  let foldersTranslated = 0;

  const processed = [];

  for (const [key, origDoc] of rawEntries) {
    const doc = structuredClone(origDoc);
    const parts = getKeyParts(key);

    if (parts && tr) {
      const col = parts.collection;

      if (col === 'folders') {
        foldersTotal++;
        if (tr.folders && tr.folders[doc.name]) {
          setOriginalName(doc, doc.name);
          doc.name = tr.folders[doc.name];
          foldersTranslated++;
        }
      } else if (col === 'adventures') {
        topTotal++;
        const entry = tr.entries?.[doc.name];
        if (entry) {
          translateAdventureDoc(doc, entry);
          topTranslated++;
        }
      } else if (['items', 'actors', 'tables', 'journal', 'macros'].includes(col)) {
        topTotal++;
        const entry = tr.entries?.[doc.name];
        if (entry) {
          setOriginalName(doc, doc.name);
          if (entry.name) {
            doc.name = col === 'tables' ? fixTableName(entry.name) : entry.name;
          }
          if (col === 'items') {
            if (entry.description !== undefined && doc.system) doc.system.description = entry.description;
            if (entry.group !== undefined && doc.system) doc.system.group = entry.group;
            if (Array.isArray(entry.titles) && Array.isArray(doc.system?.titles)) {
              doc.system.titles = doc.system.titles.map((t, idx) => ({
                ...t,
                ...(entry.titles[idx] || {}),
              }));
            }
          } else if (col === 'actors') {
            if (entry.tokenName && doc.prototypeToken) doc.prototypeToken.name = entry.tokenName;
            if (entry.notes !== undefined && doc.system) doc.system.notes = entry.notes;
            if (entry.moveNote !== undefined && doc.system) doc.system.moveNote = entry.moveNote;
          } else if (col === 'tables') {
            if (entry.description !== undefined) doc.description = entry.description;
          } else if (col === 'macros') {
            if (entry.command !== undefined) doc.command = entry.command;
          }
          topTranslated++;
        }
      } else if (col === 'actors.items') {
        subTotal++;
        const parentName = parentOrigNames.get(parts.parentId);
        const parentEntry = parentName ? tr.entries?.[parentName] : null;
        const itemTr = parentEntry?.items?.[doc.name];
        if (itemTr) {
          setOriginalName(doc, doc.name);
          if (itemTr.name) doc.name = itemTr.name;
          if (itemTr.description !== undefined && doc.system) doc.system.description = itemTr.description;
          if (itemTr.special !== undefined && doc.system?.damage) doc.system.damage.special = itemTr.special;
          subTranslated++;
        } else if (MONSTER_ITEM_FALLBACKS[doc.name]) {
          setOriginalName(doc, doc.name);
          doc.name = MONSTER_ITEM_FALLBACKS[doc.name];
          subTranslated++;
        }
      } else if (col === 'items.effects') {
        subTotal++;
        const parentName = parentOrigNames.get(parts.parentId);
        const parentEntry = parentName ? tr.entries?.[parentName] : null;
        const effTr = parentEntry?.effects?.[doc.name] || parentEntry?.effects?.[doc._id];
        if (effTr) {
          setOriginalName(doc, doc.name);
          for (const [ek, ev] of Object.entries(effTr)) {
            doc[ek] = structuredClone(ev);
          }
          subTranslated++;
        } else if (EFFECT_NAME_FALLBACKS[doc.name]) {
          setOriginalName(doc, doc.name);
          doc.name = EFFECT_NAME_FALLBACKS[doc.name];
          subTranslated++;
        }
      } else if (col === 'tables.results') {
        subTotal++;
        const parentName = parentOrigNames.get(parts.parentId);
        const parentEntry = parentName ? tr.entries?.[parentName] : null;
        const resMap = parentEntry?.results;
        const rangeKey = Array.isArray(doc.range) ? `${doc.range[0]}-${doc.range[1]}` : null;
        const isMultiDocSameRange = rangeKey ? (rangeCounts.get(`${parts.parentId}:${rangeKey}`) || 0) > 1 : false;
        const rTr = resMap
          ? ((rangeKey && resMap[rangeKey]) || resMap[doc.text] || resMap[doc.description] || resMap[doc.name])
          : null;

        // Sanitize doc link temporarily to look up translated PT-BR name in global maps
        let linkedPtName = null;
        if (typeof doc.documentUuid === 'string') {
          const normUuid = doc.documentUuid.replaceAll('Compendium.shadowdark.', `Compendium.${SYS_ID}.`);
          linkedPtName = uuidToPtName.get(normUuid) || null;
        } else if (typeof doc.documentCollection === 'string' && typeof doc.documentId === 'string') {
          const normCol = doc.documentCollection.startsWith('shadowdark.')
            ? `${SYS_ID}.${doc.documentCollection.slice('shadowdark.'.length)}`
            : doc.documentCollection;
          linkedPtName = colIdToPtName.get(`${normCol}:${doc.documentId}`) || null;
        }

        if (applyResultTranslation(doc, rTr, linkedPtName, isMultiDocSameRange)) subTranslated++;
      } else if (col === 'journal.pages') {
        subTotal++;
        const parentName = parentOrigNames.get(parts.parentId);
        const parentEntry = parentName ? tr.entries?.[parentName] : null;
        const pTr = parentEntry?.pages?.[doc.name];
        if (pTr) {
          setOriginalName(doc, doc.name);
          if (pTr.name) doc.name = pTr.name;
          if (pTr.text !== undefined) {
            if (!doc.text) doc.text = {};
            doc.text.content = pTr.text;
          }
          subTranslated++;
        }
      }
    } else if (parts && !parts.collection.includes('.') && parts.collection !== 'folders') {
      topTotal++;
    } else if (parts && parts.collection === 'folders') {
      foldersTotal++;
    } else if (parts && parts.collection.includes('.')) {
      subTotal++;
    }

    // Global fix for stale upstream Weapon Mastery effect origin (found in talents and quickstart-pregens)
    if (doc && (doc.origin === 'Compendium.shadowdark.talents.eg8u9L4gcJAxBxVX' ||
        doc.origin === `Compendium.${SYS_ID}.talents.eg8u9L4gcJAxBxVX`)) {
      doc.origin = `Compendium.${SYS_ID}.talents.Item.5bpWuaT0KTNzuzCu`;
    }
    if (packName === 'talents' && key === '!items.effects!5bpWuaT0KTNzuzCu.E7SwrOhzSAyMZ1Ec') {
      if (doc.name === 'Weapon Mastery') {
        setOriginalName(doc, 'Weapon Mastery');
        doc.name = 'Maestria em Armas';
      }
    }

    const sanitized = sanitizeValue(doc);
    processed.push([key, sanitized]);

    // Register top-level translated names for rollable-tables resolution
    if (parts && COLLECTION_TO_DOC_TYPE[parts.collection] && sanitized?.name) {
      const docType = COLLECTION_TO_DOC_TYPE[parts.collection];
      uuidToPtName.set(`Compendium.${SYS_ID}.${packName}.${docType}.${parts.parentId}`, sanitized.name);
      colIdToPtName.set(`${SYS_ID}.${packName}:${parts.parentId}`, sanitized.name);
    }
  }

  // Save readable snapshot JSON
  fs.mkdirSync(OUT_SOURCES_DIR, { recursive: true });
  const snapshotObj = {};
  for (const [k, v] of processed) snapshotObj[k] = v;
  fs.writeFileSync(
    path.join(OUT_SOURCES_DIR, `${packName}.json`),
    JSON.stringify(snapshotObj, null, 2) + '\n',
    'utf8'
  );

  // Compile LevelDB into system/packs/<pack>
  const outDir = path.join(OUT_PACKS_DIR, packName);
  if (fs.existsSync(outDir)) {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  fs.mkdirSync(outDir, { recursive: true });

  const outDb = new ClassicLevel(outDir, { valueEncoding: 'json' });
  await outDb.open();
  const batch = outDb.batch();
  for (const [k, v] of processed) batch.put(k, v);
  await batch.write();
  await outDb.close();

  return {
    packName,
    hasTr: !!tr,
    entries: processed.length,
    topTotal,
    topTranslated,
    subTotal,
    subTranslated,
    foldersTotal,
    foldersTranslated,
  };
}

async function main() {
  fs.mkdirSync(OUT_SOURCES_DIR, { recursive: true });
  fs.mkdirSync(OUT_PACKS_DIR, { recursive: true });

  const uuidToPtName = new Map();
  const colIdToPtName = new Map();

  console.log(`Building ${PACKS.length} native PT-BR compendiums (two-pass for rollable-tables)...`);
  for (const packName of PACKS) {
    const res = await processPack(packName, uuidToPtName, colIdToPtName);
    const pct = res.topTotal ? Math.round((res.topTranslated / res.topTotal) * 100) : 100;
    const subInfo = res.subTotal ? ` | sub: ${res.subTranslated}/${res.subTotal}` : '';
    const fInfo = res.foldersTotal ? ` | folders: ${res.foldersTranslated}/${res.foldersTotal}` : '';
    console.log(
      `  [${res.hasTr ? 'PT-BR' : 'ORIG '}] ${res.packName.padEnd(22)} total=${String(res.entries).padStart(4)} | docs: ${res.topTranslated}/${res.topTotal} (${pct}%)${subInfo}${fInfo}`
    );
  }
  console.log(`Indexed ${uuidToPtName.size} translated document UUIDs. Done!`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
