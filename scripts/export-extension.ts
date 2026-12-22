import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CONFIG, INITIAL_RULES } from '../src/data/defaults';
import { buildGeneratedFiles } from '../src/utils/extensionLogic';

const outDir = path.resolve(process.cwd(), 'extension');
fs.mkdirSync(outDir, { recursive: true });

const exportConfig = {
  ...DEFAULT_CONFIG,
  github: {
    ...DEFAULT_CONFIG.github,
    rulesPath: 'extension/rules.json',
  },
};

const files = buildGeneratedFiles(INITIAL_RULES, exportConfig).filter((f) => f.inZip);

for (const file of files) {
  const target = path.join(outDir, file.filename);
  fs.writeFileSync(target, file.content, 'utf8');
  if (file.filename.endsWith('.sh')) {
    fs.chmodSync(target, 0o755);
  }
}

console.log(`Exported ${files.length} files to ${outDir}:`);
for (const file of files) {
  console.log(`  - ${file.filename} (${file.bytes} B)`);
}
