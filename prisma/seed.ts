import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { HOSPITAL_FACTS } from '../src/data/facts';
import { DOCTORS } from '../src/data/doctors';
import { SPECIALTIES } from '../src/data/specialties';
import { SERVICES } from '../src/data/services';
import { TOWER_FLOORS, GRAHA_FLOORS } from '../src/data/buildings';
import { HISTORY_TIMELINE } from '../src/data/history';
import { BED_STATUS_ITEMS } from '../src/data/bed-status';

const prisma = new PrismaClient();

async function main() {
  console.log('=== MEMULAI SEEDING DATABASE RSI ISLAM SURABAYA (P1.3 IDEMPOTENT) ===');

  // 1. Seed 2 Building records (tower & graha) before Floor/Service foreign keys.
  const buildings = [
    {
      id: 'tower',
      name: HOSPITAL_FACTS.buildings.tower.name,
      totalFloors: HOSPITAL_FACTS.buildings.tower.floors,
    },
    {
      id: 'graha',
      name: HOSPITAL_FACTS.buildings.graha.name,
      totalFloors: HOSPITAL_FACTS.buildings.graha.floors,
    },
  ];

  for (const b of buildings) {
    await prisma.building.upsert({
      where: { id: b.id },
      update: { name: b.name, totalFloors: b.totalFloors },
      create: b,
    });
  }

  // 2. Seed all 20 Specialties from src/data/specialties.ts.
  for (const spec of SPECIALTIES) {
    await prisma.specialty.upsert({
      where: { id: spec.id },
      update: {
        name: spec.name,
        group: spec.group,
        summary: spec.summary,
        iconName: spec.iconName,
      },
      create: {
        id: spec.id,
        name: spec.name,
        group: spec.group,
        summary: spec.summary,
        iconName: spec.iconName,
      },
    });
  }

  // 3. Seed 20 Polyclinics linked to Specialties (for Phase 9-10 appointments compatibility).
  const polyclinicData = SPECIALTIES.map((spec) => {
    let buildingId = 'graha';
    let floor = 0;

    if (spec.id === 'urologi' || spec.id === 'estetika') {
      buildingId = 'graha';
      floor = 3;
    } else if (spec.id === 'obgyn') {
      buildingId = 'graha';
      floor = 2;
    } else if (spec.id === 'penyakit-dalam' || spec.id === 'jantung' || spec.id === 'paru') {
      buildingId = 'tower';
      floor = 3;
    } else if (spec.id === 'anestesi' || spec.id === 'bedah-saraf' || spec.id === 'btkv') {
      buildingId = 'tower';
      floor = 2;
    }

    return {
      id: spec.id,
      name: spec.name.startsWith('Poliklinik') ? spec.name : `Poliklinik ${spec.name}`,
      buildingId,
      floor,
      specialtyId: spec.id,
    };
  });

  for (const poli of polyclinicData) {
    await prisma.polyclinic.upsert({
      where: { id: poli.id },
      update: {
        name: poli.name,
        buildingId: poli.buildingId,
        floor: poli.floor,
        specialtyId: poli.specialtyId,
      },
      create: poli,
    });
  }

  // 4. Seed 24 illustrative Doctors and weekly schedules (isIllustrative = true wajib).
  for (const doc of DOCTORS) {
    const doctorRecord = await prisma.doctor.upsert({
      where: { slug: doc.slug },
      update: {
        name: doc.name,
        title: doc.title,
        specialtyId: doc.specialtyId,
        subSpecialty: doc.subSpecialty ?? null,
        penjamin: doc.penjamin,
        poli: doc.poli,
        bio: doc.bio,
        isFictional: true,
        isIllustrative: true,
        polyclinicId: doc.specialtyId,
      },
      create: {
        slug: doc.slug,
        name: doc.name,
        title: doc.title,
        specialtyId: doc.specialtyId,
        subSpecialty: doc.subSpecialty ?? null,
        penjamin: doc.penjamin,
        poli: doc.poli,
        bio: doc.bio,
        isFictional: true,
        isIllustrative: true,
        polyclinicId: doc.specialtyId,
      },
    });

    await prisma.doctorSchedule.deleteMany({
      where: { doctorId: doctorRecord.id },
    });

    for (const sch of doc.schedule) {
      await prisma.doctorSchedule.create({
        data: {
          doctorId: doctorRecord.id,
          hari: sch.hari,
          mulai: sch.mulai,
          selesai: sch.selesai,
          poli: sch.poli,
          quota: 15,
        },
      });
    }
  }

  // 5. Seed 8 verified Services with mandatory non-empty sourceNote.
  for (const s of SERVICES) {
    await prisma.service.upsert({
      where: { slug: s.slug },
      update: {
        name: s.name,
        summary: s.summary,
        description: s.description,
        buildingId: s.buildingId,
        floor: s.floor,
        open24h: s.open24h,
        highlight: s.highlight,
        verified: true,
        sourceNote: s.sourceNote,
      },
      create: {
        id: s.slug,
        slug: s.slug,
        name: s.name,
        summary: s.summary,
        description: s.description,
        buildingId: s.buildingId,
        floor: s.floor,
        open24h: s.open24h,
        highlight: s.highlight,
        verified: true,
        sourceNote: s.sourceNote,
      },
    });
  }

  // 6. Seed 13 Tower floors + 6 Graha floors respecting K4 provenance rule.
  const allFloors = [...TOWER_FLOORS, ...GRAHA_FLOORS];
  for (const f of allFloors) {
    const verified = f.known;
    const sourceNote = verified
      ? `Lampiran B PRD v2.0 / S1 rsisurabaya.com (${f.buildingId} lantai ${f.floor})`
      : null;

    await prisma.floor.upsert({
      where: {
        buildingId_floor: {
          buildingId: f.buildingId,
          floor: f.floor,
        },
      },
      update: {
        label: f.label,
        serviceSlugs: f.serviceSlugs,
        known: f.known,
        verified,
        sourceNote,
        description: f.description ?? null,
      },
      create: {
        buildingId: f.buildingId,
        floor: f.floor,
        label: f.label,
        serviceSlugs: f.serviceSlugs,
        known: f.known,
        verified,
        sourceNote,
        description: f.description ?? null,
      },
    });
  }

  // 7. Seed 15 History Milestones (1975-2026) keyed by sortOrder.
  for (let i = 0; i < HISTORY_TIMELINE.length; i++) {
    const milestone = HISTORY_TIMELINE[i];
    const sortOrder = i + 1;
    await prisma.historyMilestone.upsert({
      where: { sortOrder },
      update: {
        year: milestone.year,
        title: milestone.title,
        description: milestone.description,
        tag: milestone.tag ?? null,
      },
      create: {
        sortOrder,
        year: milestone.year,
        title: milestone.title,
        description: milestone.description,
        tag: milestone.tag ?? null,
      },
    });
  }

  // 8. Seed 6 BedStatus items.
  for (const bed of BED_STATUS_ITEMS) {
    await prisma.bedStatus.upsert({
      where: { unit: bed.unit },
      update: {
        status: bed.status,
        note: bed.note ?? null,
      },
      create: {
        unit: bed.unit,
        status: bed.status,
        note: bed.note ?? null,
      },
    });
  }

  // 9. Seed demo accounts (preserved for existing Phase 8-11 integration tests).
  const patientHash = await bcrypt.hash('PasswordDemo123!', 10);
  const adminHash = await bcrypt.hash('AdminSecure123!', 10);

  const demoPatient = await prisma.user.upsert({
    where: { email: 'pasien.demo@rsi-surabaya.test' },
    update: {
      name: 'Pasien Demo (Fiktif)',
      passwordHash: patientHash,
      role: 'PATIENT',
    },
    create: {
      email: 'pasien.demo@rsi-surabaya.test',
      name: 'Pasien Demo (Fiktif)',
      passwordHash: patientHash,
      role: 'PATIENT',
    },
  });

  const demoAdmin = await prisma.user.upsert({
    where: { email: 'admin.demo@rsi-surabaya.test' },
    update: {
      name: 'Admin Demo (Fiktif)',
      passwordHash: adminHash,
      role: 'ADMIN',
    },
    create: {
      email: 'admin.demo@rsi-surabaya.test',
      name: 'Admin Demo (Fiktif)',
      passwordHash: adminHash,
      role: 'ADMIN',
    },
  });

  await prisma.account.upsert({
    where: { id: `acc-${demoPatient.id}` },
    update: { password: patientHash },
    create: {
      id: `acc-${demoPatient.id}`,
      accountId: demoPatient.id,
      providerId: 'credential',
      userId: demoPatient.id,
      password: patientHash,
    },
  });

  await prisma.account.upsert({
    where: { id: `acc-${demoAdmin.id}` },
    update: { password: adminHash },
    create: {
      id: `acc-${demoAdmin.id}`,
      accountId: demoAdmin.id,
      providerId: 'credential',
      userId: demoAdmin.id,
      password: adminHash,
    },
  });

  // 10. Verify counts against fixture expectations (P1.7).
  const counts = {
    buildings: await prisma.building.count(),
    specialties: await prisma.specialty.count(),
    polyclinics: await prisma.polyclinic.count(),
    doctors: await prisma.doctor.count(),
    illustrativeDoctors: await prisma.doctor.count({ where: { isIllustrative: true } }),
    schedules: await prisma.doctorSchedule.count(),
    services: await prisma.service.count(),
    towerFloors: await prisma.floor.count({ where: { buildingId: 'tower' } }),
    towerVerifiedFloors: await prisma.floor.count({ where: { buildingId: 'tower', verified: true } }),
    grahaFloors: await prisma.floor.count({ where: { buildingId: 'graha' } }),
    historyMilestones: await prisma.historyMilestone.count(),
    bedStatuses: await prisma.bedStatus.count(),
  };

  console.log('\n=== RINGKASAN SEED DATABASE ===');
  console.log(JSON.stringify(counts, null, 2));

  if (
    counts.buildings !== 2 ||
    counts.specialties !== 20 ||
    counts.polyclinics !== 20 ||
    counts.doctors !== 24 ||
    counts.illustrativeDoctors !== 24 ||
    counts.services !== 8 ||
    counts.towerFloors !== 13 ||
    counts.towerVerifiedFloors !== 4 ||
    counts.grahaFloors !== 6 ||
    counts.historyMilestones !== 15 ||
    counts.bedStatuses !== 6
  ) {
    throw new Error(`Seed count mismatch: ${JSON.stringify(counts)}`);
  }

  console.log('[OK] Seed idempoten selesai sesuai jumlah fixture.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
