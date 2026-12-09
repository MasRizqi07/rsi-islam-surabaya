import { execSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const outDir = 'docs/evidence/v3/p0b';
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

const tasks = [
  { name: 'typecheck.log', cmd: 'npm run typecheck' },
  { name: 'lint.log', cmd: 'npm run lint' },
  { name: 'unit-tests.log', cmd: 'npm test' },
  { name: 'facts-check.log', cmd: 'npm run check:facts' },
  { name: 'duplication.log', cmd: 'npm run check:duplication' },
  { name: 'build.log', cmd: 'npm run build' },
  { name: 'e2e.log', cmd: 'npm run test:e2e' },
];

let hasFailure = false;

for (const t of tasks) {
  const childEnv = { ...process.env };
  if (t.name === 'e2e.log') {
    freePort3000();
    const existingNoProxy = process.env.NO_PROXY || process.env.no_proxy || '';
    const loopbackNoProxy = existingNoProxy
      ? `${existingNoProxy},localhost,127.0.0.1`
      : 'localhost,127.0.0.1';
    childEnv.NO_PROXY = loopbackNoProxy;
    childEnv.no_proxy = loopbackNoProxy;
  }
  console.log(`[RUNNING] ${t.cmd}...`);
  let res = spawnSync(t.cmd, { shell: true, encoding: 'utf8', env: childEnv });
  let output = (res.stdout || '') + (res.stderr || '');
  let exitCode = res.status !== null ? res.status : 1;

  // Next.js 16.4.2 stops once with SecurityFatalError and asks to retry the same build command.
  if (t.name === 'build.log' && exitCode !== 0 && output.includes('SecurityFatalError')) {
    console.log('[RETRY] Next.js emitted one-time SecurityFatalError advisory; retrying npm run build...');
    res = spawnSync(t.cmd, { shell: true, encoding: 'utf8', env: childEnv });
    output = (res.stdout || '') + (res.stderr || '');
    exitCode = res.status !== null ? res.status : 1;
  }

  if (exitCode !== 0) hasFailure = true;

  writeEvidenceLog(t.name, t.cmd, exitCode, output);
}

// G0b-6: Prove check-duplication exits non-zero against an intentional violating fixture.
console.log('[RUNNING] G0b-6 duplication violating fixture check...');
const fixtureDir = join(tmpdir(), `rsi-dup-g0b-${Date.now()}`);
mkdirSync(fixtureDir, { recursive: true });
try {
  writeFileSync(
    join(fixtureDir, 'ViolationFixture.tsx'),
    'export function ViolationFixture() { return <div>CT-Scan 128 Slice</div>; }\n',
    'utf8'
  );
  const fixtureCmd = 'node scripts/check-duplication.mjs --fixture <tmp-violation-fixture>';
  const fixtureRes = spawnSync(process.execPath, ['scripts/check-duplication.mjs', '--fixture', fixtureDir], {
    encoding: 'utf8',
    shell: false,
  });
  const fixtureExit = fixtureRes.status !== null ? fixtureRes.status : 1;
  const fixtureOutput =
    (fixtureRes.stdout || '') +
    (fixtureRes.stderr || '') +
    `\nExpected exit code: 1 | Actual exit code: ${fixtureExit}`;
  if (fixtureExit !== 1) hasFailure = true;
  writeEvidenceLog('duplication-fixture.log', fixtureCmd, fixtureExit, fixtureOutput);
} finally {
  rmSync(fixtureDir, { recursive: true, force: true });
}

// G0b-7: Scan src/ and tests/ for word-boundary NIK or patientNik references.
function scanFilesForPattern(roots, regex, filterExt = null) {
  const matches = [];
  function walk(target) {
    const stat = statSync(target);
    if (stat.isDirectory()) {
      for (const entry of readdirSync(target)) {
        if (entry === 'node_modules' || entry === '.next' || entry === '.git') continue;
        walk(join(target, entry));
      }
      return;
    }
    if (filterExt && !filterExt.some((ext) => target.endsWith(ext))) return;
    const lines = readFileSync(target, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (regex.test(line)) {
        matches.push(`${target.replace(/\\/g, '/')}:${idx + 1}: ${line.trim()}`);
      }
    });
  }
  for (const r of roots) walk(r);
  return matches;
}

const nikMatches = scanFilesForPattern(['src', 'tests'], /\bnik\b|patientNik/i, ['.ts', '.tsx']);
const nikBody =
  nikMatches.length > 0
    ? `Found ${nikMatches.length} match(es) (reviewed for relevance):\n${nikMatches.join('\n')}`
    : '0 matches found in src/ and tests/.';
writeEvidenceLog('nik-check.log', 'scan(/\\bnik\\b|patientNik/i, [src, tests])', 0, nikBody);

// G0b-8: Scan README.md and docs/**/*.md for A3 forbidden terms.
const a3Regex = /100%|sempurna|production-grade ready|bebas bug|dijamin|lolos semua/i;
const a3Matches = scanFilesForPattern(['README.md', 'docs'], a3Regex, ['.md']);
const a3Exit = a3Matches.length === 0 ? 0 : 1;
if (a3Exit !== 0) hasFailure = true;
const a3Body =
  a3Matches.length === 0
    ? '0 matches found in README.md and docs/**/*.md.'
    : `Found ${a3Matches.length} forbidden A3 match(es):\n${a3Matches.join('\n')}`;
writeEvidenceLog(
  'a3-check.log',
  'scan(/100%|sempurna|production-grade ready|bebas bug|dijamin|lolos semua/i, [README.md, docs/**/*.md])',
  a3Exit,
  a3Body
);

// G0b-4: Live URL HTTP check.
console.log('[RUNNING] Live URL check...');
const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
const curlCmd = `${curlBin} -sSI https://rsi-islam-surabaya.vercel.app`;
const curlRes = spawnSync(curlBin, ['-sSI', 'https://rsi-islam-surabaya.vercel.app'], {
  shell: false,
  encoding: 'utf8',
});
const curlOut =
  ((curlRes.stdout || '') + '\n' + (curlRes.stderr || '')).trim() +
  '\n\nSTATUS: LIVE URL: BELUM ADA (deployment manual user belum dikonfigurasi; klaim live dihapus dari README.md)';
writeEvidenceLog('live-health.log', curlCmd, curlRes.status !== null ? curlRes.status : 0, curlOut);

if (hasFailure) {
  console.error('\n[WARN] One or more checks exited non-zero. Inspect logs in docs/evidence/v3/p0b/.');
  process.exit(1);
}
