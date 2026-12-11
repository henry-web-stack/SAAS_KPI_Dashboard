import { count } from "drizzle-orm";
import {
  db,
  monthlyMetricsTable,
  pool,
  retentionCohortsTable,
  subscribersTable,
} from "@workspace/db";

function monthStart(offset: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
}

function dateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

async function seedMetrics(): Promise<void> {
  let metrics = await db
    .select()
    .from(monthlyMetricsTable)
    .orderBy(monthlyMetricsTable.month);

  if (metrics.length === 0) {
    const months = Array.from({ length: 24 }, (_, index) => monthStart(index - 23));
    const rows: (typeof monthlyMetricsTable.$inferInsert)[] = [];
    let totalUsers = 980;
    let mrr = 42000;

    for (let index = 0; index < months.length; index += 1) {
      const newUsers = 34 + Math.round(index * 1.45) + [0, 6, 3, 9][index % 4];
      const churnedUsers = Math.max(4, Math.round(newUsers * (0.12 + (index % 4) * 0.015)));
      totalUsers += newUsers - churnedUsers;

      const newMrr = newUsers * 38;
      const expansionMrr = Math.round(mrr * 0.028);
      const churnedMrr = churnedUsers * 38;
      mrr = Math.max(0, mrr + newMrr + expansionMrr - churnedMrr);

      rows.push({
        month: dateString(months[index]),
        newUsers,
        churnedUsers,
        totalUsers,
        mrr: mrr.toFixed(2),
        newMrr: newMrr.toFixed(2),
        expansionMrr: expansionMrr.toFixed(2),
        churnedMrr: churnedMrr.toFixed(2),
      });
    }

    await db.insert(monthlyMetricsTable).values(rows);
    metrics = await db
      .select()
      .from(monthlyMetricsTable)
      .orderBy(monthlyMetricsTable.month);
    console.log("Seeded 24 months of sample KPI metrics.");
  } else {
    console.log("Monthly metrics already exist; leaving them unchanged.");
  }

  const [cohortCount] = await db
    .select({ value: count() })
    .from(retentionCohortsTable);

  if (Number(cohortCount.value) === 0) {
    const cohorts: (typeof retentionCohortsTable.$inferInsert)[] = [];
    for (let cohortIndex = 0; cohortIndex < metrics.length; cohortIndex += 1) {
      const cohortSize = metrics[cohortIndex].newUsers;
      const age = Math.min(11, metrics.length - cohortIndex - 1);
      for (let monthIndex = 0; monthIndex <= age; monthIndex += 1) {
        const retention = Math.max(
          38,
          100 - monthIndex * 6.4 - Math.pow(monthIndex, 1.35) * 0.55,
        );
        cohorts.push({
          cohortMonth: dateString(new Date(metrics[cohortIndex].month + "T00:00:00Z")),
          monthIndex,
          retentionRate: retention.toFixed(2),
          cohortSize,
        });
      }
    }

    if (cohorts.length > 0) {
      await db.insert(retentionCohortsTable).values(cohorts);
      console.log("Seeded sample retention cohorts.");
    }
  } else {
    console.log("Retention cohorts already exist; leaving them unchanged.");
  }
}

async function seedSubscribers(): Promise<void> {
  const [subscriberCount] = await db
    .select({ value: count() })
    .from(subscribersTable);
  if (Number(subscriberCount.value) > 0) {
    console.log("Subscribers already exist; leaving them unchanged.");
    return;
  }

  const now = new Date();
  const rows: (typeof subscribersTable.$inferInsert)[] = [];
  const plans = [
    { name: "starter", mrr: 19 },
    { name: "growth", mrr: 49 },
    { name: "enterprise", mrr: 149 },
  ] as const;

  for (let index = 0; index < 180; index += 1) {
    const cohortIndex = index % 24;
    const joinedAt = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() + cohortIndex - 23,
      5 + (index % 20),
    ));
    const tenureMonths = Math.max(
      0,
      (now.getUTCFullYear() - joinedAt.getUTCFullYear()) * 12 +
        now.getUTCMonth() - joinedAt.getUTCMonth(),
    );
    const status = index % 19 === 0 ? "churned" : index % 8 === 0 ? "at_risk" : "active";
    const plan = plans[index % plans.length];
    const churnedAt = status === "churned"
      ? dateString(new Date(Date.UTC(
          joinedAt.getUTCFullYear(),
          joinedAt.getUTCMonth() + Math.max(1, Math.floor(tenureMonths / 2)),
          15,
        )))
      : null;

    rows.push({
      externalId: "demo-subscriber-" + String(index + 1).padStart(3, "0"),
      name: "Demo Customer " + String(index + 1).padStart(3, "0"),
      email: "demo-subscriber-" + String(index + 1).padStart(3, "0") + "@example.com",
      plan: plan.name,
      status,
      mrr: plan.mrr.toFixed(2),
      joinedAt: dateString(joinedAt),
      churnedAt,
      tenureMonths,
    });
  }

  await db.insert(subscribersTable).values(rows);
  console.log("Seeded 180 synthetic subscribers using example.com addresses.");
}

async function main(): Promise<void> {
  await seedMetrics();
  await seedSubscribers();
}

main()
  .catch((error: unknown) => {
    console.error("Demo data setup failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
