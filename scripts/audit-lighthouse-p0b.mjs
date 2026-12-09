/* global fetch, setTimeout */
import { spawn, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const chromePath = chromium.executablePath();
process.env.CHROME_PATH = chromePath;

const ROUTES = [
  { path: '/', slug: 'home', name: 'Beranda' },
  { path: '/igd', slug: 'igd', name: 'IGD Darurat' },
  { path: '/dokter', slug: 'dokter', name: 'Direktori Dokter' },
  { path: '/tower', slug: 'tower', name: 'Tower Directory' },
  { path: '/daftar', slug: 'daftar', name: 'Wizard Pendaftaran' },
];

const RUNS_PER_ROUTE = 5;
const CLI_FLAGS_TEMPLATE =
  '--output=json --form-factor=mobile --screenEmulation.mobile --only-categories=performance,accessibility,best-practices,seo --chrome-flags="--headless --no-sandbox --disable-gpu" --quiet';

const p0bDir = join(process.cwd(), 'docs', 'evidence', 'v3', 'p0b');
const lighthouseDir = join(p0bDir, 'lighthouse');
mkdirSync(lighthouseDir, { recursive: true });

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function roundMs(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(1)) : null;
}

// Lighthouse 13+ moved LCP element and phase breakdown into lcp-breakdown-insight.
function extractLcpDetails(audits) {
  const insightItems = audits['lcp-breakdown-insight']?.details?.items || [];
  const tableItem = insightItems.find((item) => item?.type === 'table');
  const nodeItem = insightItems.find((item) => item?.type === 'node');

  const phaseMap = {};
  for (const row of tableItem?.items || []) {
    if (row?.subpart) {
      phaseMap[row.subpart] = row.duration;
    }
  }

  let lcpElement = {
    selector: nodeItem?.selector || 'N/A',
    snippet: nodeItem?.snippet || 'N/A',
    nodeLabel: nodeItem?.nodeLabel || 'N/A',
  };

  if (lcpElement.selector === 'N/A') {
    const legacyItems = audits['largest-contentful-paint-element']?.details?.items || [];
    const legacyNode =
      legacyItems[0]?.node ||
      legacyItems[0]?.items?.[0]?.node ||
      null;
    if (legacyNode) {
      lcpElement = {
        selector: legacyNode.selector || 'N/A',
        snippet: legacyNode.snippet || 'N/A',
        nodeLabel: legacyNode.nodeLabel || 'N/A',
      };
    }
  }

  const lcpPhases = {
    timeToFirstByteMs: roundMs(phaseMap.timeToFirstByte),
    resourceLoadDelayMs: roundMs(phaseMap.resourceLoadDelay),
    resourceLoadTimeMs: roundMs(phaseMap.resourceLoadDuration ?? phaseMap.resourceLoadTime),
    elementRenderDelayMs: roundMs(phaseMap.elementRenderDelay),
  };

  return { lcpElement, lcpPhases };
}

function freePort3000() {
  if (process.platform !== 'win32') return;
  try {
    execSync(
      'powershell -NoProfile -Command "$pids = (Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue).OwningProcess | Select-Object -Unique; foreach ($p in $pids) { if ($p -gt 0) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue } }"',
      { stdio: 'ignore' }
    );
  } catch {
    // No process listening on port 3000.
  }
}

async function waitForServer(url, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status === 200) return true;
    } catch {
      // Server still booting.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server tidak merespons di ${url} setelah ${timeoutMs}ms`);
}

async function run() {
  const gitCommit = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const gitStatusRaw = execSync('git status --porcelain', { encoding: 'utf8' }).trim();
  const gitStatus = gitStatusRaw ? gitStatusRaw.split(/\r?\n/).join('; ') : 'CLEAN';
  const logLines = [];

  const log = (line = '') => {
    console.log(line);
    logLines.push(line);
  };

  log('Audit Lighthouse Mobile Lab P0b (5 Run x 5 Rute, Default Mobile Throttling 4x CPU)');
  log(`Git Commit: ${gitCommit}`);
  log(`Git Status: ${gitStatus}`);
  log(`Chromium executable: ${chromePath}`);
  log(`CLI Flags: ${CLI_FLAGS_TEMPLATE}`);
  log('');

  freePort3000();

  log('Memulai server produksi Next.js (npm run start) pada port 3000...');
  const server = spawn('npm', ['run', 'start'], {
    shell: true,
    stdio: 'pipe',
  });
  server.stderr.on('data', () => {});

  let detectedVersion = 'unknown';
  let detectedThrottling = null;

  try {
    await waitForServer('http://localhost:3000/');
    log('[OK] Server siap di http://localhost:3000/');
    log('');

    const summaryResults = [];

    for (const route of ROUTES) {
      log(`Rute: ${route.name} (${route.path}) [${RUNS_PER_ROUTE} runs]`);
      const targetUrl = `http://localhost:3000${route.path}`;
      const runs = [];

      for (let runIdx = 1; runIdx <= RUNS_PER_ROUTE; runIdx++) {
        const reportFile = join(lighthouseDir, `lighthouse-${route.slug}-run${runIdx}.json`);
        const cmd = `npx lighthouse "${targetUrl}" --output=json --output-path="${reportFile}" --form-factor=mobile --screenEmulation.mobile --only-categories=performance,accessibility,best-practices,seo --chrome-flags="--headless --no-sandbox --disable-gpu" --quiet`;

        log(`  [Run ${runIdx}/${RUNS_PER_ROUTE}] ${cmd}`);
        execSync(cmd, {
          env: { ...process.env, CHROME_PATH: chromePath },
          stdio: 'pipe',
        });

        const report = JSON.parse(readFileSync(reportFile, 'utf8'));
        if (detectedVersion === 'unknown' && report.lighthouseVersion) {
          detectedVersion = report.lighthouseVersion;
        }
        if (!detectedThrottling && report.configSettings) {
          detectedThrottling = {
            formFactor: report.configSettings.formFactor,
            throttlingMethod: report.configSettings.throttlingMethod,
            cpuSlowdownMultiplier: report.configSettings.throttling?.cpuSlowdownMultiplier,
            rttMs: report.configSettings.throttling?.rttMs,
            throughputKbps: report.configSettings.throttling?.throughputKbps,
            requestLatencyMs: report.configSettings.throttling?.requestLatencyMs,
            downloadThroughputKbps: report.configSettings.throttling?.downloadThroughputKbps,
            uploadThroughputKbps: report.configSettings.throttling?.uploadThroughputKbps,
          };
        }

        const categories = report.categories;
        const audits = report.audits;

        const perfScore = Math.round((categories.performance?.score || 0) * 100);
        const a11yScore = Math.round((categories.accessibility?.score || 0) * 100);
        const bpScore = Math.round((categories['best-practices']?.score || 0) * 100);
        const seoScore = Math.round((categories.seo?.score || 0) * 100);

        const lcp = audits['largest-contentful-paint']?.numericValue || 0;
        const cls = audits['cumulative-layout-shift']?.numericValue || 0;
        const tbt = audits['total-blocking-time']?.numericValue || 0;
        const fcp = audits['first-contentful-paint']?.numericValue || 0;

        const { lcpElement, lcpPhases } = extractLcpDetails(audits);

        runs.push({
          run: runIdx,
          scores: {
            performance: perfScore,
            accessibility: a11yScore,
            bestPractices: bpScore,
            seo: seoScore,
          },
          cwv: {
            lcpMs: Math.round(lcp),
            lcpSec: (lcp / 1000).toFixed(2),
            cls: parseFloat(cls.toFixed(3)),
            tbtMs: Math.round(tbt),
            fcpMs: Math.round(fcp),
          },
          lcpElement,
          lcpPhases,
        });

        log(
          `    -> Perf=${perfScore} | A11y=${a11yScore} | BP=${bpScore} | SEO=${seoScore} | LCP=${(lcp / 1000).toFixed(2)}s (${Math.round(lcp)}ms) | TBT=${Math.round(tbt)}ms | CLS=${cls.toFixed(3)} | TTFB=${lcpPhases.timeToFirstByteMs ?? 'N/A'}ms | RenderDelay=${lcpPhases.elementRenderDelayMs ?? 'N/A'}ms`
        );
      }

      const medianPerf = Math.round(median(runs.map((r) => r.scores.performance)));
      const medianA11y = Math.round(median(runs.map((r) => r.scores.accessibility)));
      const medianBp = Math.round(median(runs.map((r) => r.scores.bestPractices)));
      const medianSeo = Math.round(median(runs.map((r) => r.scores.seo)));
      const medianLcpMs = Math.round(median(runs.map((r) => r.cwv.lcpMs)));
      const medianTbtMs = Math.round(median(runs.map((r) => r.cwv.tbtMs)));
      const medianCls = parseFloat(median(runs.map((r) => r.cwv.cls)).toFixed(3));
      const medianFcpMs = Math.round(median(runs.map((r) => r.cwv.fcpMs)));

      const sortedByLcp = [...runs].sort((a, b) => a.cwv.lcpMs - b.cwv.lcpMs);
      const medianRun = sortedByLcp[Math.floor(sortedByLcp.length / 2)];

      const ttfbVals = runs.map((r) => r.lcpPhases.timeToFirstByteMs).filter((v) => v !== null);
      const resDelayVals = runs.map((r) => r.lcpPhases.resourceLoadDelayMs).filter((v) => v !== null);
      const resTimeVals = runs.map((r) => r.lcpPhases.resourceLoadTimeMs).filter((v) => v !== null);
      const renderDelayVals = runs.map((r) => r.lcpPhases.elementRenderDelayMs).filter((v) => v !== null);

      const medianLcpPhases = {
        timeToFirstByteMs: ttfbVals.length ? roundMs(median(ttfbVals)) : null,
        resourceLoadDelayMs: resDelayVals.length ? roundMs(median(resDelayVals)) : null,
        resourceLoadTimeMs: resTimeVals.length ? roundMs(median(resTimeVals)) : null,
        elementRenderDelayMs: renderDelayVals.length ? roundMs(median(renderDelayVals)) : null,
      };

      log(
        `  [MEDIAN ${route.path}] Perf=${medianPerf} | A11y=${medianA11y} | BP=${medianBp} | SEO=${medianSeo} | LCP=${(medianLcpMs / 1000).toFixed(2)}s (${medianLcpMs}ms) | TBT=${medianTbtMs}ms | CLS=${medianCls.toFixed(3)}`
      );
      log(
        `  [LCP ELEMENT ${route.path}] ${medianRun.lcpElement.selector} :: ${medianRun.lcpElement.snippet}`
      );
      log(
        `  [LCP PHASES ${route.path}] TTFB=${medianLcpPhases.timeToFirstByteMs ?? 'N/A'}ms | ResourceLoadDelay=${medianLcpPhases.resourceLoadDelayMs ?? 'N/A'}ms | ResourceLoadTime=${medianLcpPhases.resourceLoadTimeMs ?? 'N/A'}ms | ElementRenderDelay=${medianLcpPhases.elementRenderDelayMs ?? 'N/A'}ms`
      );
      log('');

      summaryResults.push({
        name: route.name,
        path: route.path,
        slug: route.slug,
        median: {
          scores: {
            performance: medianPerf,
            accessibility: medianA11y,
            bestPractices: medianBp,
            seo: medianSeo,
          },
          cwv: {
            lcpMs: medianLcpMs,
            lcpSec: (medianLcpMs / 1000).toFixed(2),
            cls: medianCls,
            tbtMs: medianTbtMs,
            fcpMs: medianFcpMs,
          },
          lcpElement: medianRun.lcpElement,
          lcpPhases: medianLcpPhases,
          passTargets: {
            performance: medianPerf >= 90,
            accessibility: medianA11y >= 95,
            bestPractices: medianBp >= 95,
            lcp: medianLcpMs <= 2500,
            cls: medianCls <= 0.1,
            tbt: medianTbtMs <= 200,
          },
        },
        runs,
      });
    }

    log(`Lighthouse Version: ${detectedVersion}`);
    log(`Verified Throttling Config: ${JSON.stringify(detectedThrottling)}`);

    const summaryPayload = {
      meta: {
        command: 'node scripts/audit-lighthouse-p0b.mjs',
        exitCode: 0,
        gitCommit,
        gitStatus,
        generatedAt: new Date().toISOString(),
        lighthouseVersion: detectedVersion,
        runsPerRoute: RUNS_PER_ROUTE,
        cliFlags: CLI_FLAGS_TEMPLATE,
        throttling: detectedThrottling,
      },
      routes: summaryResults,
    };

    const summaryPath = join(p0bDir, 'lighthouse-summary.json');
    writeFileSync(summaryPath, JSON.stringify(summaryPayload, null, 2), 'utf8');
    log(`[DONE] Summary written to ${summaryPath}`);

    const logPath = join(p0bDir, 'lighthouse.log');
    const a1Header = `# A1 | cmd: node scripts/audit-lighthouse-p0b.mjs | exit: 0 | head: ${gitCommit} | git_status: ${gitStatus}`;
    const fullLog = [
      a1Header,
      '# Command: node scripts/audit-lighthouse-p0b.mjs',
      '# Exit Code: 0',
      `# Git Commit: ${gitCommit}`,
      `# Git Status: ${gitStatus}`,
      '',
      ...logLines,
      '',
    ].join('\n');
    writeFileSync(logPath, fullLog, 'utf8');
    console.log(`[DONE] Log written to ${logPath}`);
  } finally {
    if (process.platform === 'win32' && server.pid) {
      try {
        execSync(`taskkill /PID ${server.pid} /T /F`, { stdio: 'ignore' });
      } catch {
        server.kill();
      }
    } else {
      server.kill();
    }
    freePort3000();
  }
}

run().catch((err) => {
  console.error('Error saat menjalankan audit Lighthouse:', err);
  process.exit(1);
});
