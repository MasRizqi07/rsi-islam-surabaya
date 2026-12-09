import { execSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  writeFileSync,
  rmSync,
  readdirSync,
  readFileSync,
  statSync,
  existsSync,
} from 'node:fs';
import { join } from 'node:path';

const outDir = 'docs/evidence/v3/p1';
mkdirSync(outDir, { recursive: true });

const gitCommit = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
const gitStatusRaw = execSync('git status --porcelain', { encoding: 'utf8' }).trim();
const gitStatus = gitStatusRaw ? gitStatusRaw.split(/\r?\n/).join('; ') : 'CLEAN';

function writeEvidenceLog(fileName, cmd, exitCode, body) {
  const a1Line = `# A1 | cmd: ${cmd} | exit: ${exitCode} | head: ${gitCommit} | git_status: ${gitStatus}`;
  const content = [
    a1Line,
    `# Command: ${cmd}`,
    `# Exit Code: ${exitCode}`,
    `# Git Commit: ${gitCommit}`,
    `# Git Status: ${gitStatus}`,
    '',
    body.trim(),
    '',
  ].join('\n');

  const filePath = join(outDir, fileName);
  writeFileSync(filePath, content, 'utf8');
  console.log(`[DONE] Wrote ${filePath} (Exit Code: ${exitCode})`);
}

function freePort3000() {
  if (process.platform !== 'win32') return;
  try {
    execSync(
      'powershell -NoProfile -Command "$pids = (Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue).OwningProcess | Select-Object -Unique; foreach ($p in $pids) { if ($p -gt 0) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue } }"',
      { stdio: 'ignore' }
    );
  } catch {
    // Port 3000 already free.
  }
}

function scanFiles(roots, regex, filterExt = null) {
  const matches = [];
  function walk(target) {
    if (!existsSync(target)) return;
    const stat = statSync(target);
    if (stat.isDirectory()) {
      for (const entry of readdirSync(target)) {
        if (entry === 'node_modules' || entry === '.git') continue;
        walk(join(target, entry));
      }
      return;
    }
    if (filterExt && !filterExt.some((ext) => target.endsWith(ext))) return;
    const content = readFileSync(target, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (regex.test(line)) {
        matches.push(`${target.replace(/\\/g, '/')}:${idx + 1}: ${line.trim().slice(0, 180)}`);
      }
    });
  }
  for (const r of roots) walk(r);
  return matches;
}

let hasFailure = false;

function runTask(fileName, cmd, options = {}) {
  const childEnv = { ...process.env };
  if (options.loopbackNoProxy) {
    freePort3000();
    const existing = process.env.NO_PROXY || process.env.no_proxy || '';
    const loopback = existing ? `${existing},localhost,127.0.0.1` : 'localhost,127.0.0.1';
    childEnv.NO_PROXY = loopback;
    childEnv.no_proxy = loopback;
  }

  console.log(`[RUNNING] ${cmd}...`);
  let res = spawnSync(cmd, { shell: true, encoding: 'utf8', env: childEnv });
  let output = (res.stdout || '') + (res.stderr || '');
  let exitCode = res.status !== null ? res.status : 1;

  if (options.retryOnNextAdvisory && exitCode !== 0 && output.includes('SecurityFatalError')) {
    console.log('[RETRY] Next.js emitted one-time SecurityFatalError advisory; retrying build...');
    res = spawnSync(cmd, { shell: true, encoding: 'utf8', env: childEnv });
    output = (res.stdout || '') + (res.stderr || '');
    exitCode = res.status !== null ? res.status : 1;
  }

  if (exitCode !== 0) hasFailure = true;
  writeEvidenceLog(fileName, cmd, exitCode, output);
}

// 1. Empty DB migrate deploy + migrate diff + 2x idempotent seed
runTask('migrate-and-seed-empty-db.log', 'node scripts/verify-p1-db.mjs');

// 2. Typecheck & Lint
runTask('typecheck.log', 'npm run typecheck');
runTask('lint.log', 'npm run lint');

// 3. Gate G1: Intentional ESLint violation (@/data/* imported from src/app) must fail
console.log('[RUNNING] Intentional ESLint no-restricted-imports violation probe...');
const lintProbePath = join('src', 'app', '__p1_lint_probe__.ts');
try {
  writeFileSync(
    lintProbePath,
    "import { DOCTORS } from '@/data/doctors';\nexport const probeCount = DOCTORS.length;\n",
    'utf8'
  );
  const cmd = `npx eslint "${lintProbePath.replace(/\\/g, '/')}"`;
  const res = spawnSync(cmd, { shell: true, encoding: 'utf8' });
  const exitCode = res.status !== null ? res.status : 1;
  const output =
    ((res.stdout || '') + (res.stderr || '')).trim() +
    `\n\nExpected exit code: 1 | Actual exit code: ${exitCode}`;
  if (exitCode === 0) hasFailure = true;
  writeEvidenceLog('lint-violation-fixture.log', cmd, exitCode, output);
} finally {
  rmSync(lintProbePath, { force: true });
}

// 4. Unit & PostgreSQL integration tests + facts + duplication
runTask('unit-and-integration-tests.log', 'npm test');
runTask('facts-check.log', 'npm run check:facts');
runTask('duplication.log', 'npm run check:duplication');

// 5. P1.9: Prove importing a server repository from a "use client" module fails next build
console.log('[RUNNING] P1.9 server-only client import build failure probe...');
const clientProbeDir = join('src', 'app', 'p1-client-probe');
mkdirSync(clientProbeDir, { recursive: true });
try {
  writeFileSync(
    join(clientProbeDir, 'page.tsx'),
    "'use client';\nimport { getDoctors } from '@/server/repositories/doctors';\nexport default function ClientProbe() {\n  return <button type=\"button\" onClick={() => void getDoctors()}>probe</button>;\n}\n",
    'utf8'
  );
  const cmd = 'npm run build (with temporary "use client" import of @/server/repositories/doctors)';
  let res = spawnSync('npm run build', { shell: true, encoding: 'utf8' });
  let output = (res.stdout || '') + (res.stderr || '');
  let exitCode = res.status !== null ? res.status : 1;
  if (exitCode !== 0 && output.includes('SecurityFatalError') && !output.includes('server-only')) {
    res = spawnSync('npm run build', { shell: true, encoding: 'utf8' });
    output = (res.stdout || '') + (res.stderr || '');
    exitCode = res.status !== null ? res.status : 1;
  }
  const verified = exitCode !== 0 && output.includes('server-only');
  if (!verified) hasFailure = true;
  writeEvidenceLog(
    'server-only-client-import-fail.log',
    cmd,
    exitCode,
    output.trim() + `\n\nVerified build failed due to server-only boundary: ${verified}`
  );
} finally {
  rmSync(clientProbeDir, { recursive: true, force: true });
}

// 6. Clean DB-backed production build
runTask('build.log', 'npm run build', { retryOnNextAdvisory: true });

// 7. P1.9: Verify .next/static has zero DATABASE_URL or postgres:// strings
console.log('[RUNNING] P1.9 bundle secret scan (.next/static)...');
const secretMatches = scanFiles(['.next/static'], /DATABASE_URL|postgres:\/\//);
const secretExit = secretMatches.length === 0 ? 0 : 1;
if (secretExit !== 0) hasFailure = true;
const secretBody =
  secretMatches.length === 0
    ? '0 matches for /DATABASE_URL|postgres:\\/\\// in .next/static.'
    : `Found ${secretMatches.length} match(es):\n${secretMatches.join('\n')}`;
writeEvidenceLog(
  'bundle-secret-grep.log',
  'scan(/DATABASE_URL|postgres:\\/\\//, [.next/static])',
  secretExit,
  secretBody
);

// 8. E2E Playwright tests against clean DB-backed production build
runTask('e2e.log', 'npm run test:e2e', { loopbackNoProxy: true });

// 9. A3 forbidden words scan in README.md and docs/**/*.md
const a3Matches = scanFiles(
  ['README.md', 'docs'],
  /100%|sempurna|production-grade ready|bebas bug|dijamin|lolos semua/i,
  ['.md']
);
const a3Exit = a3Matches.length === 0 ? 0 : 1;
if (a3Exit !== 0) hasFailure = true;
writeEvidenceLog(
  'a3-check.log',
  'scan(/100%|sempurna|production-grade ready|bebas bug|dijamin|lolos semua/i, [README.md, docs/**/*.md])',
  a3Exit,
  a3Matches.length === 0
    ? '0 matches found in README.md and docs/**/*.md.'
    : `Found ${a3Matches.length} forbidden A3 match(es):\n${a3Matches.join('\n')}`
);

if (hasFailure) {
  console.error('\n[WARN] One or more Gate G1 checks failed. Inspect docs/evidence/v3/p1/.');
  process.exit(1);
}
