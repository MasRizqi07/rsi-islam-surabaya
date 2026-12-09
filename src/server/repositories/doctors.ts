import 'server-only';
import { z } from 'zod';
import { db } from '@/server/db';
import { DoctorSchema } from '@/data/schema';
import type { Doctor } from '@/data/types';

const DbDoctorSchema = DoctorSchema.extend({
  isIllustrative: z.literal(true),
});

function mapDoctorRecord(record: {
  slug: string;
  name: string;
  title: string;
  specialtyId: string;
  subSpecialty: string | null;
  penjamin: string[];
  poli: string[];
  bio: string;
  isFictional: boolean;
  isIllustrative: boolean;
  schedules: Array<{
    hari: string;
    mulai: string;
    selesai: string;
    poli: string;
  }>;
}): Doctor {
  return DbDoctorSchema.parse({
    slug: record.slug,
    name: record.name,
    title: record.title,
    specialtyId: record.specialtyId,
    subSpecialty: record.subSpecialty ?? undefined,
    penjamin: record.penjamin,
    poli: record.poli,
    bio: record.bio,
    isFictional: record.isFictional,
    isIllustrative: record.isIllustrative,
    schedule: record.schedules.map((s) => ({
      hari: s.hari,
      mulai: s.mulai,
      selesai: s.selesai,
      poli: s.poli,
    })),
  });
}

export async function getDoctors(): Promise<Doctor[]> {
  const records = await db.doctor.findMany({
    include: {
      schedules: {
        orderBy: [{ hari: 'asc' }, { mulai: 'asc' }],
      },
    },
    orderBy: { name: 'asc' },
  });

  return records.map(mapDoctorRecord);
}

export async function getDoctorBySlug(slug: string): Promise<Doctor | null> {
  const record = await db.doctor.findUnique({
    where: { slug },
    include: {
      schedules: {
        orderBy: [{ hari: 'asc' }, { mulai: 'asc' }],
      },
    },
  });

  if (!record) return null;
  return mapDoctorRecord(record);
}

export async function getDoctorSlugs(): Promise<string[]> {
  const records = await db.doctor.findMany({
    select: { slug: true },
    orderBy: { slug: 'asc' },
  });

  return z.array(z.string().min(3)).parse(records.map((r) => r.slug));
}
