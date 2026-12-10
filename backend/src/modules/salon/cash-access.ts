import { ConflictException } from '@nestjs/common';
import type { PoolClient } from 'pg';

export async function requireOpenDrawer(client: PoolClient, branchId: string, date: string) {
  const result = await client.query('SELECT 1 FROM salon_cash_closes WHERE branch_id=$1 AND service_date=$2 AND reopened_at IS NULL',
    [branchId,date]);
  if (result.rowCount) throw new ConflictException({ code: 'CASHIER_CLOSED' });
}
