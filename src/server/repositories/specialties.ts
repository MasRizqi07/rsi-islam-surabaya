import 'server-only';
import { db } from '@/server/db';
import { SpecialtySchema } from '@/data/schema';
import type { Specialty } from '@/data/types';

export async function getSpecialties(): Promise<Specialty[]> {
  const records = await db.specialty.findMany({
    orderBy: { name: 'asc' },
  });

  return records.map((r) =>
    SpecialtySchema.parse({
      id: r.id,
      name: r.name,
      group: r.group,
      summary: r.summary,
      iconName: r.iconName,
    })
  );
}

const QUICK_SPECIALTY_IDS = ['penyakit-dalam', 'anak', 'jantung', 'obgyn', 'mata'] as const;

export async function getQuickSpecialties(): Promise<Specialty[]> {
  const records = await db.specialty.findMany({
    where: { id: { in: [...QUICK_SPECIALTY_IDS] } },
  });

  const validated = records.map((r) =>
    SpecialtySchema.parse({
      id: r.id,
      name: r.name,
      group: r.group,
      summary: r.summary,
      iconName: r.iconName,
    })
  );

  return QUICK_SPECIALTY_IDS.map((id) => validated.find((s) => s.id === id)).filter(
    (s): s is Specialty => Boolean(s)
  );
}

export async function getSpecialtyById(id: string): Promise<Specialty | null> {
  const record = await db.specialty.findUnique({
    where: { id },
  });

  if (!record) return null;

  return SpecialtySchema.parse({
    id: record.id,
    name: record.name,
    group: record.group,
    summary: record.summary,
    iconName: record.iconName,
  });
}
