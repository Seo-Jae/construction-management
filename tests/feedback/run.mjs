// node tests/feedback/run.mjs — isolated Windows renderer with no live DB or session.
import { build } from 'vite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const outDir = mkdtempSync(join(tmpdir(), 'wooklim-feedback-'));
try {
  await build({
    root: resolve('tests/feedback'), configFile: resolve('vite.config.js'), base: './', logLevel: 'error',
    // Expose the existing editors to this offline test bundle only.
    plugins: [{
      name: 'dialog-test-exports',
      transform(code, id) {
        if (id.endsWith('/src/page/MainDashboard.jsx')) return code + '\nexport { NoticeManageDialog };';
        if (id.endsWith('/src/page/ExpenseResolution.jsx')) return code + '\nexport { TollPdfImportDialog };';
      },
    }],
    resolve: { alias: [{ find: /^(\.\.\/)+supabaseClient(\.js)?$/, replacement: resolve('tests/feedback/fixtures.js') }] },
    build: { outDir, emptyOutDir: false },
  });
  const electron = createRequire(import.meta.url)('../../desktop/node_modules/electron');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(electron, [resolve('tests/feedback/window.cjs'), outDir],
    { env, stdio: 'inherit', timeout: 45000, windowsHide: true });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true, maxRetries: 3 });
}
