// Supabase Send Email auth hook: sends six-digit signup and recovery codes
// through EmailJS. Supabase Auth generates and verifies the code.
//
// Required secrets (Supabase Dashboard > Edge Functions > Secrets, or `supabase secrets set`):
//   EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, EMAILJS_PRIVATE_KEY
//   SEND_EMAIL_HOOK_SECRET  (generated when you create the hook in Authentication > Hooks)
//
// The EmailJS template receives to_email, otp_code, subject, heading, message,
// and security_note. See supabase/email-templates/auth.html.

import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import { AUTH_EMAIL_CONTENT, authEmailProblem } from "./authEmailRules.js";
import { accountEmailDomainProblem } from "./emailDomains.js";

interface AuthHookPayload {
  user: { email: string; user_metadata?: { role?: string } };
  email_data: {
    token: string;
    email_action_type: string;
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export async function handleAuthEmail(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: { message: "Method not allowed" } }, 405);

  // 1. Only accept requests signed by Supabase Auth (stops strangers using your EmailJS quota).
  const hookSecret = (Deno.env.get("SEND_EMAIL_HOOK_SECRET") ?? "").replace("v1,whsec_", "");
  if (!hookSecret) {
    console.error("SEND_EMAIL_HOOK_SECRET is not set.");
    return json({ error: { message: "Email hook is not configured." } }, 500);
  }

  let payload: AuthHookPayload;
  try {
    const raw = await req.text();
    payload = new Webhook(hookSecret).verify(raw, Object.fromEntries(req.headers)) as AuthHookPayload;
  } catch (error) {
    console.error("Rejected unsigned/invalid hook request:", error instanceof Error ? error.message : String(error));
    return json({ error: { message: "Invalid signature" } }, 401);
  }

  const { user, email_data } = payload;

  // 2. This app only uses codes for sign-up and password reset.
  const emailProblem = authEmailProblem(email_data);
  if (emailProblem) {
    console.error(emailProblem);
    return json({ error: { message: emailProblem } }, 400);
  }
  // Also covers sign-ups sent straight to Supabase instead of through the app's form.
  // Recruiters must sign up with a work email, not a free email service (FR-AUTH-02).
  if (email_data.email_action_type === "signup") {
    const domainProblem = accountEmailDomainProblem(user.email, user.user_metadata?.role, { supabaseUrl: Deno.env.get("SUPABASE_URL") });
    // Supabase Auth shows a hook's own message only when the reply is HTTP 200 with an
    // error object; any other status becomes "Unexpected status code returned from hook".
    if (domainProblem) return json({ error: { http_code: 422, message: domainProblem } });
  }
  const content = AUTH_EMAIL_CONTENT[email_data.email_action_type as keyof typeof AUTH_EMAIL_CONTENT];

  // 3. Send through EmailJS's REST API.
  const missing = ["EMAILJS_SERVICE_ID", "EMAILJS_TEMPLATE_ID", "EMAILJS_PUBLIC_KEY", "EMAILJS_PRIVATE_KEY"]
    .filter((name) => !Deno.env.get(name));
  if (missing.length) {
    console.error(`Missing EmailJS secrets: ${missing.join(", ")}`);
    return json({ error: { message: "Email service is not configured." } }, 500);
  }

  try {
    const response = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: Deno.env.get("EMAILJS_SERVICE_ID"),
        template_id: Deno.env.get("EMAILJS_TEMPLATE_ID"),
        user_id: Deno.env.get("EMAILJS_PUBLIC_KEY"),
        accessToken: Deno.env.get("EMAILJS_PRIVATE_KEY"),
        template_params: {
          to_email: user.email,
          otp_code: email_data.token, // the 6-digit code Supabase generated
          email_type: content.subject, // compatibility with the existing EmailJS template
          subject: content.subject,
          heading: content.heading,
          message: content.message,
          security_note: content.securityNote,
        },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`EmailJS error ${response.status}:`, errorText);
      return json({ error: { message: "Failed to send email" } }, 500);
    }
    return json({});
  } catch (error) {
    console.error("EmailJS request failed:", error instanceof Error ? error.message : String(error));
    return json({ error: { message: "Failed to send email" } }, 500);
  }
}
