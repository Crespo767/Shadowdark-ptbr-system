import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const SRC = path.join(ROOT, 'system');

function resolveFoundryDataDir() {
  if (process.env.FOUNDRY_DATA_DIR) {
    return path.resolve(process.env.FOUNDRY_DATA_DIR);
  }
  const candidates = [];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'FoundryVTT', 'Data'));
  }
  candidates.push(path.join(os.homedir(), 'Documents', 'FoundryVTT', 'Data'));
  candidates.push(path.join(os.homedir(), 'foundrydata', 'Data'));
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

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

  const dataDir = resolveFoundryDataDir();
  if (!dataDir) {
    console.warn('AVISO: Pasta Data do Foundry VTT não detectada localmente.');
    console.warn('Defina a variável de ambiente FOUNDRY_DATA_DIR para fazer deploy local.');
    console.warn('Exemplo (PowerShell): $env:FOUNDRY_DATA_DIR="C:\\caminho\\para\\FoundryVTT\\Data"; node ./scripts/deploy.mjs');
    process.exit(0);
  }

  const dest = path.join(dataDir, 'systems', 'shadowdark-ptbr-system');

  // Ensure no active Foundry LOCK prevents clean sync
  const locks = findLocks(dest);
  const busyLocks = locks.filter(l => !testWritable(l));
  if (busyLocks.length > 0) {
    console.error('ERRO: Há compêndios abertos/bloqueados pelo Foundry VTT:');
    for (const l of busyLocks) console.error('  -', l);
    console.error('Feche o mundo (retorne à tela de Setup) ou feche o Foundry antes de fazer deploy.');
    process.exit(1);
  }

  if (fs.existsSync(dest)) {
    fs.rmSync(dest, { recursive: true, force: true });
  }
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(SRC, dest, { recursive: true });

  console.log(`Deploy concluído com sucesso:`);
  console.log(`  De:   ${SRC}`);
  console.log(`  Para: ${dest}`);
}

main();
