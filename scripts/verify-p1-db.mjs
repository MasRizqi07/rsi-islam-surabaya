import { execSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { PrismaClient } from '@prisma/client';

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envTxt = readFileSync('.env', 'utf8');
  const match = envTxt.match(/^DATABASE_URL="?([^"\r\n]+)"?/m);
  if (!match) {
    throw new Error('DATABASE_URL not found in environment or .env');
  }
  return match[1];
}

function redactUrl(raw) {
  return raw.replace(/:\/\/[^@]+@/, '://***:***@');
}

async function queryRowCounts(prisma) {
  const rows = await prisma.$queryRawUnsafe(`
    SELECT 'Building' AS table_name, COUNT(*)::int AS row_count FROM "Building"
    UNION ALL SELECT 'Floor', COUNT(*)::int FROM "Floor"
    UNION ALL SELECT 'Floor (tower)', COUNT(*)::int FROM "Floor" WHERE "buildingId" = 'tower'
    UNION ALL SELECT 'Floor (graha)', COUNT(*)::int FROM "Floor" WHERE "buildingId" = 'graha'
    UNION ALL SELECT 'Specialty', COUNT(*)::int FROM "Specialty"
    UNION ALL SELECT 'Polyclinic', COUNT(*)::int FROM "Polyclinic"
    UNION ALL SELECT 'Doctor', COUNT(*)::int FROM "Doctor"
    UNION ALL SELECT 'Doctor (isIllustrative=true)', COUNT(*)::int FROM "Doctor" WHERE "isIllustrative" = true
    UNION ALL SELECT 'DoctorSchedule', COUNT(*)::int FROM "DoctorSchedule"
    UNION ALL SELECT 'Service', COUNT(*)::int FROM "Service"
    UNION ALL SELECT 'HistoryMilestone', COUNT(*)::int FROM "HistoryMilestone"
    UNION ALL SELECT 'BedStatus', COUNT(*)::int FROM "BedStatus"
    ORDER BY table_name;
  `);
  return rows;
}

async function main() {
  const baseRaw = loadDatabaseUrl();
  const baseUrl = new URL(baseRaw);
  const testDb = 'rsi_islam_p1_verify';

  const adminUrl = new URL(baseUrl.toString());
  adminUrl.pathname = '/postgres';

  const testUrl = new URL(baseUrl.toString());
  testUrl.pathname = `/${testDb}`;

  console.log(`Target empty verification DB: ${redactUrl(testUrl.toString())}`);

  const admin = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${testDb}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${testDb}"`);
  } finally {
    await admin.$disconnect();
  }

  const testEnv = { ...process.env, DATABASE_URL: testUrl.toString() };

  try {
    console.log('\n=== 1. prisma migrate deploy on EMPTY DB ===');
    const deployOut = execSync('npx prisma migrate deploy', { env: testEnv, encoding: 'utf8' });
    console.log(deployOut.trim());

    console.log('\n=== 2. prisma migrate diff (expect empty diff, exit 0) ===');
    const diffRes = spawnSync(
      'npx',
      [
        'prisma',
        'migrate',
        'diff',
        '--from-url',
        testUrl.toString(),
        '--to-schema-datamodel',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      { env: testEnv, shell: true, encoding: 'utf8' }
    );
    console.log(((diffRes.stdout || '') + (diffRes.stderr || '')).trim());
    console.log(`migrate diff exit code: ${diffRes.status}`);
    if (diffRes.status !== 0) {
      throw new Error(`prisma migrate diff detected drift (exit ${diffRes.status})`);
    }

    const client = new PrismaClient({ datasources: { db: { url: testUrl.toString() } } });
    try {
      console.log('\n=== 3. Seed Run #1 ===');
      const seed1 = execSync('npm run db:seed', { env: testEnv, encoding: 'utf8' });
      console.log(seed1.trim());
      const counts1 = await queryRowCounts(client);
      console.log('SQL row counts after Seed #1:');
      console.table(counts1);

      console.log('\n=== 4. Seed Run #2 (idempotency check) ===');
      const seed2 = execSync('npm run db:seed', { env: testEnv, encoding: 'utf8' });
      console.log(seed2.trim());
      const counts2 = await queryRowCounts(client);
      console.log('SQL row counts after Seed #2:');
      console.table(counts2);

      const same = JSON.stringify(counts1) === JSON.stringify(counts2);
      console.log(`Idempotent row counts match (Run #1 === Run #2): ${same}`);
      if (!same) {
        throw new Error('Seed is NOT idempotent: row counts changed between run 1 and run 2');
      }
    } finally {
      await client.$disconnect();
    }
  } finally {
    const adminCleanup = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
    try {
      await adminCleanup.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${testDb}" WITH (FORCE)`);
      console.log('\n[CLEANUP] Dropped temporary verification DB.');
    } finally {
      await adminCleanup.$disconnect();
    }
  }
}

main().catch((err) => {
  console.error('[FATAL]', err?.message || err);
  process.exit(1);
});
