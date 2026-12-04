// Legacy function name retained for existing deployments during the hook switch.
import { handleAuthEmail } from "../_shared/authEmailHandler.ts";

Deno.serve(handleAuthEmail);
