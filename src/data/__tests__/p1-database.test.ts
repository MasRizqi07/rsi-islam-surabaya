import { describe, it, expect } from 'vitest';
import { prisma } from '@/lib/db';
import {
  getBedStatuses,
  getBuildings,
  getDoctorBySlug,
  getDoctors,
  getDoctorSlugs,
  getGrahaFloors,
  getHistoryMilestones,
  getServiceBySlug,
  getServices,
  getServiceSlugs,
  getSpecialties,
  getTowerFloors,
} from '@/server/repositories';

describe('P1.7 PostgreSQL Foundation & Constraint Integration Tests', () => {
  it('jumlah baris di PostgreSQL sama dengan fixture (20 poli, 24 dokter, 8 layanan, 13 Tower + 6 Graha, 15 sejarah, 6 bed)', async () => {
    const [
      buildings,
      specialties,
      doctors,
      services,
      towerFloors,
      grahaFloors,
      milestones,
      beds,
    ] = await Promise.all([
      prisma.building.count(),
      prisma.specialty.count(),
      prisma.doctor.findMany(),
      prisma.service.findMany(),
      prisma.floor.findMany({ where: { buildingId: 'tower' }, orderBy: { floor: 'asc' } }),
      prisma.floor.findMany({ where: { buildingId: 'graha' }, orderBy: { floor: 'asc' } }),
      prisma.historyMilestone.count(),
      prisma.bedStatus.count(),
    ]);

    expect(buildings).toBe(2);
    expect(specialties).toBe(20);
    expect(doctors).toHaveLength(24);
    expect(doctors.every((d) => d.isIllustrative === true)).toBe(true);
    expect(services).toHaveLength(8);
    expect(services.every((s) => s.verified === true && Boolean(s.sourceNote?.trim()))).toBe(true);
    expect(towerFloors).toHaveLength(13);
    expect(towerFloors.filter((f) => f.verified).map((f) => f.floor)).toEqual([2, 3, 4, 7]);
    expect(towerFloors.filter((f) => !f.verified)).toHaveLength(9);
    expect(grahaFloors).toHaveLength(6);
    expect(grahaFloors.every((f) => f.verified && Boolean(f.sourceNote?.trim()))).toBe(true);
    expect(milestones).toBe(15);
    expect(beds).toBe(6);
  });

  it('DB CHECK constraint menolak Floor terverifikasi tanpa sourceNote (null atau spasi kosong)', async () => {
    await expect(
      prisma.floor.create({
        data: {
          buildingId: 'tower',
          floor: 99,
          label: 'Lantai Uji Null',
          serviceSlugs: [],
          known: true,
          verified: true,
          sourceNote: null,
        },
      })
    ).rejects.toThrow(/floor_verified_requires_source_note|23514|CHECK/i);

    await expect(
      prisma.floor.create({
        data: {
          buildingId: 'tower',
          floor: 98,
          label: 'Lantai Uji Spasi',
          serviceSlugs: [],
          known: true,
          verified: true,
          sourceNote: '   ',
        },
      })
    ).rejects.toThrow(/floor_verified_requires_source_note|23514|CHECK/i);
  });

  it('DB CHECK constraint menolak Service terverifikasi tanpa sourceNote', async () => {
    await expect(
      prisma.service.create({
        data: {
          id: 'svc-invalid-check',
          slug: 'svc-invalid-check',
          name: 'Layanan Uji Tanpa Sumber',
          summary: 'Ringkasan uji layanan tanpa catatan sumber publik.',
          description: 'Deskripsi uji layanan terverifikasi yang seharusnya ditolak database.',
          buildingId: 'tower',
          floor: 2,
          open24h: false,
          highlight: false,
          verified: true,
          sourceNote: '   ',
        },
      })
    ).rejects.toThrow(/service_verified_requires_source_note|23514|CHECK/i);
  });

  it('DB Foreign Key menolak baris yatim (orphan Floor, Doctor, dan DoctorSchedule)', async () => {
    await expect(
      prisma.floor.create({
        data: {
          buildingId: 'gedung-tidak-ada',
          floor: 1,
          label: 'Lantai Yatim',
          serviceSlugs: [],
          known: false,
          verified: false,
          sourceNote: null,
        },
      })
    ).rejects.toThrow(/Floor_buildingId_fkey|23503|Foreign key/i);

    await expect(
      prisma.doctor.create({
        data: {
          slug: 'dr-yatim-fk-test',
          name: 'dr. Yatim FK',
          title: 'dr. Yatim FK, Sp.Test',
          specialtyId: 'spesialis-tidak-ada',
          penjamin: ['umum'],
          poli: ['reguler'],
          bio: 'Pengujian penolakan foreign key yatim pada tabel Doctor.',
          isFictional: true,
          isIllustrative: true,
        },
      })
    ).rejects.toThrow(/Doctor_specialtyId_fkey|23503|Foreign key/i);

    await expect(
      prisma.doctorSchedule.create({
        data: {
          doctorId: 'dokter-id-tidak-ada',
          hari: 'senin',
          mulai: '08:00',
          selesai: '10:00',
          poli: 'reguler',
        },
      })
    ).rejects.toThrow(/DoctorSchedule_doctorId_fkey|23503|Foreign key/i);
  });

  it('seluruh repository P1.4 mengembalikan data tervalidasi Zod sesuai fixture', async () => {
    const [
      buildings,
      specialties,
      doctors,
      doctorSlugs,
      services,
      serviceSlugs,
      towerFloors,
      grahaFloors,
      milestones,
      beds,
    ] = await Promise.all([
      getBuildings(),
      getSpecialties(),
      getDoctors(),
      getDoctorSlugs(),
      getServices(),
      getServiceSlugs(),
      getTowerFloors(),
      getGrahaFloors(),
      getHistoryMilestones(),
      getBedStatuses(),
    ]);

    expect(buildings).toHaveLength(2);
    expect(specialties).toHaveLength(20);
    expect(doctors).toHaveLength(24);
    expect(doctorSlugs).toHaveLength(24);
    expect(services).toHaveLength(8);
    expect(serviceSlugs).toHaveLength(8);
    expect(towerFloors).toHaveLength(13);
    expect(grahaFloors).toHaveLength(6);
    expect(milestones).toHaveLength(15);
    expect(beds).toHaveLength(6);

    const sampleDoc = await getDoctorBySlug('dr-fauzi-rachman-sppd');
    expect(sampleDoc?.isIllustrative).toBe(true);
    const sampleSvc = await getServiceBySlug('hemodialisis');
    expect(sampleSvc?.verified).toBe(true);
  });
});
