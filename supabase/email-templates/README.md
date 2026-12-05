# EmailJS message templates

The Edge Functions send the wording and dynamic values. EmailJS controls the final
subject and HTML body, so update the two templates in the EmailJS dashboard to
show the new copy.

## Account codes (`EMAILJS_TEMPLATE_ID`)

- **To Email:** `{{to_email}}`
- **Subject:** `{{subject}}`
- **Content (HTML mode):** paste [`auth.html`](auth.html)

This one template handles both email confirmation and password reset. It receives
`heading`, `message`, `otp_code`, and `security_note`. Keep the code as a six-digit
text value. `email_type` is also sent for compatibility with the previous template.

## Application updates (`EMAILJS_NOTIFICATION_TEMPLATE_ID`)

- **To Email:** `{{to_email}}`
- **Subject:** `{{subject}}`
- **Content (HTML mode):** paste [`notification.html`](notification.html)

The template receives `heading`, `message`, `details_html`, `details_text`,
`action_url`, and `action_label`. The HTML uses triple braces only for
`details_html`, which the Edge Function escapes before sending. Other values use
EmailJS's normal escaped double braces.

After saving each template, use EmailJS **Test It** to preview a signup code, a
password reset code, and a status email. Deploy the updated `confirm-email` and
`send-notification-email` Edge Functions before testing the new dynamic copy.
