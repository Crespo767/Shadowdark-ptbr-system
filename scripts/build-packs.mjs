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
  'rollable-tables',
  'solodark-journals',
  'spell-effects',
  'spells',
  'talents',
];

const SYS_ID = 'shadowdark-ptbr-system';
const MYSTERY_ICON = 'icons/svg/mystery-man.svg';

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
    s = s.replaceAll('Compendium.shadowdark.', `Compendium.${SYS_ID}.`);
    s = s.replaceAll('"system.shadowdark"', `"system.${SYS_ID}"`);

    // Exact restricted asset replacements
    if (isRestrictedImagePath(s)) {
      if (s.trim().startsWith('<') || s.includes('src="') || s.includes("src='")) {
        // HTML content: rewrite restricted img srcs cleanly
        s = s.replace(
          /(?:systems\/shadowdark\/assets\/(?:tokens|quickstart|logo|artwork|scenes)\/|modules\/shadowdark-rpg-(?:fr|br)\/)[^"'\s)]+/g,
          MYSTERY_ICON
        );
      } else {
        return shouldBlankInsteadOfIcon(fieldKey) ? '' : MYSTERY_ICON;
      }
    }

    // Remaining systems/shadowdark/ references (e.g., mappings)
    s = s.replaceAll('systems/shadowdark/', `systems/${SYS_ID}/`);
    return s;
  }

  if (Array.isArray(val)) {
    return val.map(v => sanitizeValue(v, fieldKey));
  }

  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      // Special handling for scene background.src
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

function applyResultTranslation(resultDoc, trResult) {
  if (!trResult) return false;
  const text = typeof trResult === 'string' ? trResult : trResult.description;
  if (typeof text !== 'string') return false;
  if ('description' in resultDoc) resultDoc.description = text;
  if ('text' in resultDoc) resultDoc.text = text;
  if (!('description' in resultDoc) && !('text' in resultDoc)) resultDoc.text = text;
  return true;
}

function translateTableResultsObj(resultsObj, trResultsMap) {
  if (!resultsObj || !trResultsMap) return 0;
  let count = 0;
  if (Array.isArray(resultsObj)) {
    for (const r of resultsObj) {
      const rangeKey = Array.isArray(r.range) ? `${r.range[0]}-${r.range[1]}` : null;
      const tr = (rangeKey && trResultsMap[rangeKey]) || trResultsMap[r.text] || trResultsMap[r.description] || trResultsMap[r.name];
      if (applyResultTranslation(r, tr)) count++;
    }
  }
  return count;
}

function translateAdventureDoc(adv, entry) {
  if (!entry) return { translated: 0, total: 1 };
  setOriginalName(adv, adv.name);
  if (entry.name) adv.name = entry.name;
  if (entry.description) adv.description = entry.description;
  if (entry.caption) adv.caption = entry.caption;

  // Folders
  if (Array.isArray(adv.folders) && entry.folders) {
    for (const f of adv.folders) {
      if (entry.folders[f.name]) {
        setOriginalName(f, f.name);
        f.name = entry.folders[f.name];
      }
    }
  }

  // Scenes (never copy foreground/src from shadowdark-rpg-fr!)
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
      // Strip proprietary map artwork (will also be caught by sanitizeValue)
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

  // Actors (including embedded items)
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

  // Items
  if (Array.isArray(adv.items) && entry.items) {
    for (const item of adv.items) {
      const tr = entry.items[item.name];
      if (!tr) continue;
      setOriginalName(item, item.name);
      if (tr.name) item.name = tr.name;
      if (tr.description !== undefined && item.system) item.system.description = tr.description;
    }
  }

  // Tables
  if (Array.isArray(adv.tables) && entry.tables) {
    for (const table of adv.tables) {
      const tr = entry.tables[table.name];
      if (!tr) continue;
      setOriginalName(table, table.name);
      if (tr.name) table.name = tr.name;
      if (tr.description !== undefined) table.description = tr.description;
      if (tr.results) translateTableResultsObj(table.results, tr.results);
    }
  }

  // Journals (Adventure stores them under `journal` in Foundry v13)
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

  // Macros
  if (Array.isArray(adv.macros) && entry.macros) {
    for (const macro of adv.macros) {
      const tr = entry.macros[macro.name];
      if (!tr) continue;
      setOriginalName(macro, macro.name);
      if (tr.name) macro.name = tr.name;
      if (tr.command !== undefined) macro.command = tr.command;
    }
  }

  return { translated: 1, total: 1 };
}

function getKeyParts(key) {
  // e.g. !actors.items!<aid>.<iid> -> { collection: 'actors.items', idPart: '<aid>.<iid>', parentId: '<aid>', docId: '<iid>' }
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

async function processPack(packName) {
  const srcDir = path.join(SRC_PACKS_DIR, packName);
  const rawEntries = await readAllEntries(srcDir);
  const tr = loadTranslation(packName);

  // Map top-level parentId -> original doc name for sub-document lookup
  const parentOrigNames = new Map();
  for (const [k, v] of rawEntries) {
    const parts = getKeyParts(k);
    if (!parts) continue;
    if (!parts.collection.includes('.') && parts.collection !== 'folders') {
      parentOrigNames.set(parts.parentId, v?.name);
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
        }
      } else if (col === 'tables.results') {
        subTotal++;
        const parentName = parentOrigNames.get(parts.parentId);
        const parentEntry = parentName ? tr.entries?.[parentName] : null;
        const resMap = parentEntry?.results;
        if (resMap) {
          const rangeKey = Array.isArray(doc.range) ? `${doc.range[0]}-${doc.range[1]}` : null;
          const rTr =
            (rangeKey && resMap[rangeKey]) ||
            resMap[doc.text] ||
            resMap[doc.description] ||
            resMap[doc.name];
          if (applyResultTranslation(doc, rTr)) subTranslated++;
        }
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

    const sanitized = sanitizeValue(doc);
    processed.push([key, sanitized]);
  }

  // Save readable snapshot JSON in pack-sources/<pack>.json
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

  console.log(`Building ${PACKS.length} native PT-BR compendiums...`);
  const summary = [];
  for (const packName of PACKS) {
    const res = await processPack(packName);
    summary.push(res);
    const pct = res.topTotal ? Math.round((res.topTranslated / res.topTotal) * 100) : 100;
    const subInfo = res.subTotal ? ` | sub: ${res.subTranslated}/${res.subTotal}` : '';
    const fInfo = res.foldersTotal ? ` | folders: ${res.foldersTranslated}/${res.foldersTotal}` : '';
    console.log(
      `  [${res.hasTr ? 'PT-BR' : 'ORIG '}] ${res.packName.padEnd(22)} total=${String(res.entries).padStart(4)} | docs: ${res.topTranslated}/${res.topTotal} (${pct}%)${subInfo}${fInfo}`
    );
  }
  console.log('Done building all compendiums.');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
