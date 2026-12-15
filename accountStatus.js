// Accounts are soft deleted (see the soft_delete_and_updated_at migration): the row
// stays in the database, but its owner can no longer sign in or use the API.

export const ACCOUNT_DELETED_MESSAGE = 'This account has been deactivated. Contact support to restore it.';

export async function isAccountDeleted(supabase, userId) {
  const { data, error } = await supabase.rpc('account_is_deleted', { p_user_id: userId });
  // PGRST202: the migration has not been run on this project, so nothing is soft deleted yet.
  if (error && error.code !== 'PGRST202') throw error;
  return data === true;
}
