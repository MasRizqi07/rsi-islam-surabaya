import 'server-only';
import { z } from 'zod';
import { db } from '@/server/db';
import { ServiceSchema } from '@/data/schema';
import type { Service } from '@/data/types';

function mapServiceRecord(record: {
  slug: string;
  name: string;
  summary: string;
  description: string;
  buildingId: string;
  floor: number;
  open24h: boolean;
  highlight: boolean;
  verified: boolean;
  sourceNote: string | null;
}): Service {
  return ServiceSchema.parse({
    slug: record.slug,
    name: record.name,
    summary: record.summary,
    description: record.description,
    buildingId: record.buildingId,
    floor: record.floor,
    open24h: record.open24h,
    highlight: record.highlight,
    verified: record.verified,
    sourceNote: record.sourceNote ?? '',
  });
}

export async function getServices(): Promise<Service[]> {
  const records = await db.service.findMany({
    orderBy: { name: 'asc' },
  });

  return records.map(mapServiceRecord);
}

export async function getServiceBySlug(slug: string): Promise<Service | null> {
  const record = await db.service.findUnique({
    where: { slug },
  });

  if (!record) return null;
  return mapServiceRecord(record);
}

export async function getServiceSlugs(): Promise<string[]> {
  const records = await db.service.findMany({
    select: { slug: true },
    orderBy: { slug: 'asc' },
  });

  return z.array(z.string().min(2)).parse(records.map((r) => r.slug));
}
