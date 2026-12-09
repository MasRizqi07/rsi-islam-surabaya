# ADR 0002: Prisma 6.19.3 Setup & PostgreSQL 16 Configuration

## Status
Accepted (P1.1, 2026-12-09)

## Context
Fase P1 memindahkan pembacaan data publik (poliklinik/spesialisasi, dokter + jadwal, layanan, gedung + lantai, garis waktu sejarah, status kamar) dari fixture statis `src/data/*` ke PostgreSQL dengan validasi skema di batas repository. Konfigurasi Prisma harus diverifikasi terhadap versi terpasang di repositori (`prisma@6.19.3` dan `@prisma/client@6.19.3`).

## Verification Against Installed Version
Pemeriksaan `npx prisma --version` pada workspace mencatat:
- `prisma`: `6.19.3`
- `@prisma/client`: `6.19.3`
- `Query Engine (Node-API)`: `libquery-engine` (`node_modules/@prisma/engines/query_engine-windows.dll.node`)
- Generator: `provider = "prisma-client-js"` (output standar `@prisma/client`)
- Datasource: `provider = "postgresql"`, `url = env("DATABASE_URL")`

## Decisions
1. **Tanpa driver adapter eksternal untuk koneksi TCP Node.js:** Pada Prisma 6.x (berbeda dengan Prisma 7 yang mewajibkan driver adapter pada `prisma.config.ts`), `prisma-client-js` mendukung koneksi PostgreSQL langsung melalui `libquery-engine` dan `DATABASE_URL` tanpa `@prisma/adapter-pg` maupun paket `pg` tambahan. Hal ini menjaga jumlah dependency minimal (Laziness Ladder) sekaligus kompatibel dengan Next.js 16 App Router (Node.js runtime) dan PostgreSQL 16 (`docker-compose.yml` dan GitHub Actions service container).
2. **Validasi env terpusat dengan Zod:** `src/server/env.ts` mengimpor `server-only` dan memvalidasi `DATABASE_URL` (wajib berawalan `postgresql://` atau `postgres://`) saat startup/akses server, gagal keras bila tidak valid.
3. **Isolasi batas server (`server-only`):** `src/server/env.ts`, `src/server/db.ts`, dan seluruh modul `src/server/repositories/*` diawali `import 'server-only'` sehingga setiap impor tidak sengaja dari komponen `"use client"` digagalkan saat `next build`.
4. **Migrasi SQL eksplisit + DB CHECK constraints:** Skema dikelola melalui berkas migrasi di `prisma/migrations/` dan diterapkan dengan `prisma migrate deploy` (bukan `prisma db push`). Constraint provenance `CHECK` pada tabel `Floor` dan `Service` (`verified = true` mewajibkan `sourceNote` tidak kosong setelah trim) serta partial unique index `unique_active_doctor_slot` dicatat langsung di SQL migrasi.
5. **Tanpa silent fallback ke fixture:** Repository di `src/server/repositories/*` membaca PostgreSQL, memvalidasi ulang baris hasil query menggunakan skema Zod (`src/data/schema.ts`), dan melempar error bila koneksi DB gagal agar outage tidak tersamarkan.

## Consequences
- `next build` dan `generateStaticParams` membutuhkan koneksi PostgreSQL aktif yang sudah dimigrasi dan di-seed (`npx prisma migrate deploy && npm run db:seed`).
- CI (`.github/workflows/ci.yml`) menjalankan service container `postgres:16` dan menjalankan migrasi + seed sebelum `test`, `build`, dan `test:e2e`.
- Untuk upgrade di masa depan ke Prisma 7+, migrasi ke `prisma.config.ts` dan `@prisma/adapter-pg` akan memerlukan ADR tersendiri.
