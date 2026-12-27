import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const SYS_DIR = path.join(ROOT, 'system');
const DIST_DIR = path.join(ROOT, 'dist');
const ENV_PATH = path.join(ROOT, '.env');
const REPO = 'Crespo767/Shadowdark-ptbr-system';
const ZIP_NAME = 'shadowdark-ptbr-system.zip';

const args = new Set(process.argv.slice(2));
const PACK_ONLY = args.has('--pack-only');
const PUBLISH = args.has('--publish');

// Precompute CRC32 table for pure-Node ZIP creation (guarantees POSIX '/' separators everywhere)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function loadEnvToken() {
  if (process.env.GITHUB_ACCESS_TOKEN) return process.env.GITHUB_ACCESS_TOKEN.trim();
  if (!fs.existsSync(ENV_PATH)) return null;
  const lines = fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = trimmed.match(/^GITHUB_ACCESS_TOKEN\s*[:=]\s*(.+)$/);
    if (m) return m[1].trim();
  }
  return null;
}

function walkFiles(dir, baseDir = dir) {
  const results = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else if (ent.isFile() && ent.name !== 'LOCK') {
      const relPosix = path.relative(baseDir, full).split(path.sep).join('/');
      results.push({ full, relPosix });
    }
  }
  return results.sort((a, b) => a.relPosix.localeCompare(b.relPosix));
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  return { dosDate, dosTime };
}

function createZip(srcDir, outZipPath) {
  const files = walkFiles(srcDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const raw = fs.readFileSync(file.full);
    const stat = fs.statSync(file.full);
    const { dosDate, dosTime } = dosDateTime(stat.mtime);
    const nameBuf = Buffer.from(file.relPosix, 'utf8');
    const crc = crc32(raw);

    // Store already-compressed binary formats directly for speed & smaller CPU cost
    const alreadyCompressed = /\.(webp|png|jpg|jpeg|zip|gz)$/i.test(file.relPosix);
    const method = alreadyCompressed ? 0 : 8;
    const data = method === 8 ? zlib.deflateRawSync(raw, { level: 6 }) : raw;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034B50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // Extra length

    localParts.push(localHeader, nameBuf, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014B50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // Extra length
    centralHeader.writeUInt16LE(0, 32); // Comment length
    centralHeader.writeUInt16LE(0, 34); // Disk start
    centralHeader.writeUInt16LE(0, 36); // Internal attr
    centralHeader.writeUInt32LE(0, 38); // External attr
    centralHeader.writeUInt32LE(offset, 42); // Local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + data.length;
  }

  const centralDirSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054B50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.mkdirSync(path.dirname(outZipPath), { recursive: true });
  fs.writeFileSync(outZipPath, Buffer.concat([...localParts, ...centralParts, eocd]));

  return { fileCount: files.length, sampleEntries: files.slice(0, 10).map(f => f.relPosix) };
}

async function ghFetch(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'shadowdark-ptbr-system-release-script',
      ...(options.headers || {}),
    },
  });
  return res;
}

async function publishRelease(version, zipPath, systemJsonPath) {
  const token = loadEnvToken();
  if (!token) {
    throw new Error('GITHUB_ACCESS_TOKEN não encontrado no .env nem nas variáveis de ambiente.');
  }

  const tag = `v${version}`;
  const releaseTitle = `${tag} — Correções no fluxo de ataque, rolagem e aplicação de dano`;
  const releaseBody = [
    `## Correções (\`${tag}\`)`,
    '',
    '- **Namespace da flag `rollConfig` corrigido (`ChatSD.mjs` / `ChatMessageSD.mjs`):**',
    '  - Novas mensagens salvam em `flags.shadowdark-ptbr-system.rollConfig` (com fallback para mensagens legadas em `flags.shadowdark.rollConfig`), restaurando aplicação de dano/cura, rolagem manual de dano e re-rolagem no chat.',
    '  - `UtilitySD.mjs`: `createHotbarMacro` atualizado para `flags.shadowdark-ptbr-system.itemMacro`.',
    '- **Aplicação de dano no chat (`ChatMessageSD.mjs` / `pt-BR.json`):**',
    '  - Suporte a múltiplos tokens selecionados (com deduplicação de atores vinculados).',
    '  - Notificação de erro quando nenhum token está selecionado.',
    '  - Diálogo de reaplicação migrado para `DialogV2.confirm` (`.shadowdark.sd-dialog`).',
    '  - Correção de corrida assíncrona nos ícones/tooltips de `.apply-damage` com textos mais claros em PT-BR (`Aplicar {damageType} ao alvo` e `Aplicar {damageType} ao(s) token(s) selecionado(s)`).',
    '- **Rolagens e críticos (`RollSD.mjs` / `dice.mjs`):**',
    '  - `RollSD.success`: 20 natural sempre conta como sucesso (rolando dano crítico mesmo contra CA alta) e 1 natural sempre conta como falha.',
    '  - `applyCriticalHit` corrigido para fórmulas com 2+ dígitos e `D` maiúsculo.',
    '  - `rerollFromMessage` clona `rollConfig` antes de mutar.',
    '- **Dano e derrota de NPC (`ActorSD.mjs`):**',
    '  - `applyDamage` aguarda `await this.update(...)` e marca NPC como derrotado para qualquer dano positivo que zere os PV (inclusive resistência `0.5x`, nunca em cura).',
    '- **Template do card de chat (`roll-card.hbs`):**',
    '  - Corrigida tag `<div class="shadowdark chat-card">` e botão manual de dano localizado (`Rolar`).',
    '- **Pergaminhos, poções e foco de NPC (`PlayerSD.mjs` / `NpcSheetSD.mjs` / `NpcSD.mjs`):**',
    '  - `_learnSpell` e `usePotion` corrigidos de `actorId` para `actorUuid` (evitando erro ao aprender magia e perda indevida do pergaminho).',
    '  - Teste de foco de NPC agora propaga `cast.focus = true` e não marca a magia como perdida ao falhar foco.',
  ].join('\n');

  let release;
  const existingRes = await ghFetch(`https://api.github.com/repos/${REPO}/releases/tags/${tag}`, token);
  if (existingRes.ok) {
    release = await existingRes.json();
    console.log(`Release ${tag} já existe (id=${release.id}). Atualizando...`);
    const patchRes = await ghFetch(`https://api.github.com/repos/${REPO}/releases/${release.id}`, token, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: releaseTitle, body: releaseBody, draft: false, prerelease: false }),
    });
    if (!patchRes.ok) {
      throw new Error(`Falha ao atualizar release ${tag}: ${patchRes.status} ${await patchRes.text()}`);
    }
    release = await patchRes.json();
  } else if (existingRes.status === 404) {
    console.log(`Criando release ${tag}...`);
    const createRes = await ghFetch(`https://api.github.com/repos/${REPO}/releases`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: 'main',
        name: releaseTitle,
        body: releaseBody,
        draft: false,
        prerelease: false,
      }),
    });
    if (!createRes.ok) {
      throw new Error(`Falha ao criar release ${tag}: ${createRes.status} ${await createRes.text()}`);
    }
    release = await createRes.json();
  } else {
    throw new Error(`Falha ao consultar release ${tag}: ${existingRes.status} ${await existingRes.text()}`);
  }

  const assetsToUpload = [
    { filePath: zipPath, name: ZIP_NAME, contentType: 'application/zip' },
    { filePath: systemJsonPath, name: 'system.json', contentType: 'application/json' },
  ];

  const uploadBase = release.upload_url.replace(/\{.*$/, '');
  for (const asset of assetsToUpload) {
    const oldAsset = (release.assets || []).find(a => a.name === asset.name);
    if (oldAsset) {
      console.log(`  Removendo asset existente: ${asset.name} (id=${oldAsset.id})`);
      const delRes = await ghFetch(`https://api.github.com/repos/${REPO}/releases/assets/${oldAsset.id}`, token, {
        method: 'DELETE',
      });
      if (!delRes.ok) {
        throw new Error(`Falha ao remover asset ${asset.name}: ${delRes.status} ${await delRes.text()}`);
      }
    }

    const buf = fs.readFileSync(asset.filePath);
    console.log(`  Enviando asset: ${asset.name} (${(buf.length / (1024 * 1024)).toFixed(2)} MB)...`);
    const upRes = await ghFetch(`${uploadBase}?name=${encodeURIComponent(asset.name)}`, token, {
      method: 'POST',
      headers: {
        'Content-Type': asset.contentType,
        'Content-Length': String(buf.length),
      },
      body: buf,
    });
    if (!upRes.ok) {
      throw new Error(`Falha ao enviar asset ${asset.name}: ${upRes.status} ${await upRes.text()}`);
    }
    const uploaded = await upRes.json();
    console.log(`  [OK] ${uploaded.name} -> ${uploaded.browser_download_url}`);
  }

  console.log(`\nRelease ${tag} publicada com sucesso: ${release.html_url}`);
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const sysJsonPath = path.join(SYS_DIR, 'system.json');
  const sysJson = JSON.parse(fs.readFileSync(sysJsonPath, 'utf8'));

  if (pkg.version !== sysJson.version) {
    throw new Error(`Versão divergente: package.json=${pkg.version} vs system/system.json=${sysJson.version}`);
  }
  const expectedDownload = `https://github.com/${REPO}/releases/download/v${sysJson.version}/${ZIP_NAME}`;
  if (sysJson.download !== expectedDownload) {
    throw new Error(`system.json download inesperado:\n  atual:    ${sysJson.download}\n  esperado: ${expectedDownload}`);
  }

  // Verify all 21 compiled packs exist
  const packsDir = path.join(SYS_DIR, 'packs');
  if (!fs.existsSync(packsDir)) {
    throw new Error('Pasta system/packs não existe. Execute "node ./scripts/compile-packs.mjs" primeiro.');
  }
  for (const p of sysJson.packs) {
    const pDir = path.join(packsDir, p.name);
    if (!fs.existsSync(pDir)) {
      throw new Error(`Compêndio compilado ausente: ${pDir}`);
    }
  }

  const zipPath = path.join(DIST_DIR, ZIP_NAME);
  console.log(`Empacotando system/ -> ${zipPath}...`);
  const { fileCount, sampleEntries } = createZip(SYS_DIR, zipPath);
  const stat = fs.statSync(zipPath);
  console.log(`  Arquivos empacotados: ${fileCount}`);
  console.log(`  Tamanho do .zip:      ${(stat.size / (1024 * 1024)).toFixed(2)} MB (${stat.size} bytes)`);
  console.log(`  Primeiras entradas:`);
  for (const e of sampleEntries) console.log(`    - ${e}`);
  if (!fs.existsSync(path.join(SYS_DIR, 'system.json'))) {
    throw new Error('system.json ausente na raiz de system/.');
  }
  if (sampleEntries.some(e => e.includes('\\'))) {
    throw new Error('Separador de caminho Windows "\\" detectado no .zip!');
  }

  if (PUBLISH && !PACK_ONLY) {
    await publishRelease(sysJson.version, zipPath, sysJsonPath);
  } else if (!PACK_ONLY) {
    console.log('\nUse --pack-only para apenas gerar o .zip ou --publish para publicar a Release no GitHub.');
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
