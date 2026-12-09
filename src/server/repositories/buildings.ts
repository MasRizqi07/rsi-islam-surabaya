import 'server-only';
import { db } from '@/server/db';
import { BuildingSchema, FloorInfoSchema } from '@/data/schema';
import type { Building, BuildingId, FloorInfo } from '@/data/types';

export async function getBuildings(): Promise<Building[]> {
  const records = await db.building.findMany({
    orderBy: { id: 'asc' },
  });

  return records.map((r) =>
    BuildingSchema.parse({
      id: r.id,
      name: r.name,
      totalFloors: r.totalFloors,
    })
  );
}

export async function getFloors(buildingId?: BuildingId): Promise<FloorInfo[]> {
  const records = await db.floor.findMany({
    where: buildingId ? { buildingId } : undefined,
    orderBy: { floor: 'desc' },
  });

  return records.map((r) =>
    FloorInfoSchema.parse({
      buildingId: r.buildingId,
      floor: r.floor,
      label: r.label,
      serviceSlugs: r.serviceSlugs,
      known: r.known,
      verified: r.verified,
      sourceNote: r.sourceNote ?? undefined,
      description: r.description ?? undefined,
    })
  );
}

export async function getTowerFloors(): Promise<FloorInfo[]> {
  return getFloors('tower');
}

export async function getGrahaFloors(): Promise<FloorInfo[]> {
  return getFloors('graha');
}
