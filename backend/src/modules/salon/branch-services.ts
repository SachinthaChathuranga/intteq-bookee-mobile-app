import type { PoolClient } from 'pg';

export const serviceColumns = 'id, name, description, price_lkr AS "priceLkr", duration_minutes AS "durationMinutes", category';
export const branchServiceColumns = `${serviceColumns}, branch_id AS "branchId", template_id AS "templateId", is_active AS "active"`;

export async function enableBranchTemplates(client: PoolClient, ownerId: string, branchIds: string[], templateIds: string[]) {
  if (!branchIds.length || !templateIds.length) return [];
  return (await client.query<{ id: string }>(`WITH templates AS (
    SELECT * FROM service_templates WHERE owner_id=$1 AND archived_at IS NULL AND id=ANY($3::uuid[])
    ORDER BY id FOR SHARE
  ) INSERT INTO services (branch_id,template_id,name,description,price_lkr,duration_minutes,category)
    SELECT branch,id,name,description,price_lkr,duration_minutes,category FROM templates CROSS JOIN unnest($2::uuid[]) AS branch
    ON CONFLICT (branch_id,template_id) DO UPDATE SET is_active=true RETURNING ${branchServiceColumns}`,
  [ownerId,branchIds,templateIds])).rows;
}
