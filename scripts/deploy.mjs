import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const SRC = path.join(ROOT, 'system');
const DEST = 'C:/Users/heito/Documents/FoundryVTT/Data/systems/shadowdark-ptbr-system';

function findLocks(dir) {
  const locks = [];
  if (!fs.existsSync(dir)) return locks;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) locks.push(...findLocks(p));
    else if (ent.name === 'LOCK') locks.push(p);
  }
  return locks;
}

function testWritable(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r+');
    fs.closeSync(fd);
    return true;
  } catch {
    return false;
  }
}

function main() {
  if (!fs.existsSync(SRC)) {
    throw new Error(`Pasta fonte não encontrada: ${SRC}`);
  }

  // Ensure no active Foundry LOCK prevents clean sync
  const locks = findLocks(DEST);
  const busyLocks = locks.filter(l => !testWritable(l));
  if (busyLocks.length > 0) {
    console.error('ERRO: Há compêndios abertos/bloqueados pelo Foundry VTT:');
    for (const l of busyLocks) console.error('  -', l);
    console.error('Feche o mundo (retorne à tela de Setup) ou feche o Foundry antes de fazer deploy.');
    process.exit(1);
  }

  if (fs.existsSync(DEST)) {
    fs.rmSync(DEST, { recursive: true, force: true });
  }
  fs.mkdirSync(DEST, { recursive: true });
  fs.cpSync(SRC, DEST, { recursive: true });

  console.log(`Deploy concluído com sucesso:`);
  console.log(`  De:   ${SRC}`);
  console.log(`  Para: ${DEST}`);
}

main();
