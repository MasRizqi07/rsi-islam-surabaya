import 'server-only';
import { db } from '@/server/db';
import { HistoryMilestoneSchema } from '@/data/schema';
import type { HistoryMilestone } from '@/data/types';

export async function getHistoryMilestones(): Promise<HistoryMilestone[]> {
  const records = await db.historyMilestone.findMany({
    orderBy: { sortOrder: 'asc' },
  });

  return records.map((r) =>
    HistoryMilestoneSchema.parse({
      year: r.year,
      title: r.title,
      description: r.description,
      tag: r.tag ?? undefined,
    })
  );
}
