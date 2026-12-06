// Shared HTML wrapper so every automated email looks like it came from the
// same product — dark branded header, white body, hairline section borders,
// system font stack, single-column layout (mobile responsive by default
// since nothing is fixed-width beyond the 600px outer table).

/**
 * Text that came from users (names, titles, school names…) must never be
 * pasted into email HTML as-is: a teacher named `<a href=…>` would become a
 * real link in everyone's inbox. These helpers escape every plain string
 * they're given; markup that is meant to stay markup is wrapped in SafeHtml
 * (only built by this file's own helpers, or `safeHtml()` on fixed markup).
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class SafeHtml {
  constructor(readonly html: string) {}
  toString(): string {
    return this.html;
  }
}

/** Marks fixed, trusted markup (never user input) so the helpers keep it. */
export function safeHtml(html: string): SafeHtml {
  return new SafeHtml(html);
}

export type EmailText = string | number | SafeHtml;

function render(value: EmailText): string {
  return value instanceof SafeHtml ? value.html : escapeHtml(value);
}

const SYSTEM_FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function emailLayout(params: {
  title: EmailText;
  /** Already-built markup; escape user values inside it with escapeHtml(). */
  bodyHtml: string;
  footerText?: EmailText;
}): string {
  const { bodyHtml } = params;
  const title = render(params.title);
  const footerText = render(params.footerText ?? 'This is an automated message from EduPortal');

  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f4f4f4;font-family:${SYSTEM_FONT};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e5e5e5;">
            <tr>
              <td style="background:#0b0b0b;padding:24px 32px;">
                <span style="color:#ffffff;font-size:20px;font-weight:700;font-family:${SYSTEM_FONT};">EduPortal</span>
                <div style="color:#c3c2b7;font-size:13px;margin-top:4px;font-family:${SYSTEM_FONT};">${title}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;font-family:${SYSTEM_FONT};color:#0b0b0b;">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;background:#f9f9f7;border-top:1px solid #e5e5e5;">
                <p style="margin:0;font-size:12px;color:#898781;font-family:${SYSTEM_FONT};">${footerText}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** `innerHtml` is markup built from these helpers; the title is text. */
export function emailSection(title: EmailText, innerHtml: string): string {
  return `<div style="margin-bottom:20px;border:1px solid #e1e0d9;border-radius:6px;padding:16px;">
    <h3 style="margin:0 0 10px;font-size:14px;color:#0b0b0b;">${render(title)}</h3>
    ${innerHtml}
  </div>`;
}

export function emailStat(label: EmailText, value: EmailText): string {
  return `<p style="margin:4px 0;font-size:13px;color:#52514e;"><strong style="color:#0b0b0b;">${render(label)}:</strong> ${render(value)}</p>`;
}

export function emailBadge(text: EmailText, color: string): SafeHtml {
  return safeHtml(
    `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${escapeHtml(color)};color:#ffffff;font-size:12px;font-weight:600;">${render(text)}</span>`
  );
}

export function emailList(items: EmailText[]): string {
  if (items.length === 0) return '<p style="margin:4px 0;font-size:13px;color:#898781;">None</p>';
  return `<ul style="margin:4px 0;padding-left:18px;font-size:13px;color:#52514e;">${items
    .map((i) => `<li style="margin:2px 0;">${render(i)}</li>`)
    .join('')}</ul>`;
}
