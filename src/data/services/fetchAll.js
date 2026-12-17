export const PAGE_SIZE = 1000; // the most rows Supabase returns per request

/**
 * Reads every row of a query, a page at a time. `query` must build a fresh query on each call
 * and sort on a unique column (such as id) last, so rows are not skipped or repeated between pages.
 */
export async function fetchAll(query) {
  const rows = [];
  for (;;) {
    const { data, error } = await query().range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}
