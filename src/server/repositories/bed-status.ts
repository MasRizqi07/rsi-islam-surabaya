import 'server-only';
import { db } from '@/server/db';
import { BedStatusItemSchema } from '@/data/schema';
import type { BedStatusItem } from '@/data/types';

const UNIT_ORDER: BedStatusItem['unit'][] = [
  'ICU',
  'ICCU',
  'HCU',
  'NICU',
  'PICU',
  'Rawat Inap Reguler',
];

export async function getBedStatuses(): Promise<BedStatusItem[]> {
  const records = await db.bedStatus.findMany();

  const validated = records.map((r) =>
    BedStatusItemSchema.parse({
      unit: r.unit,
      status: r.status,
      note: r.note ?? undefined,
    })
  );

  return validated.sort(
    (a, b) => UNIT_ORDER.indexOf(a.unit) - UNIT_ORDER.indexOf(b.unit)
  );
}
