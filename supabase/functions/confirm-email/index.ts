// Configure this URL as the Supabase Auth Send Email HTTP hook. Supabase Auth
// calls it before creating a signed-in session for a new email/password user.
import { handleAuthEmail } from "../_shared/authEmailHandler.ts";

Deno.serve(handleAuthEmail);
