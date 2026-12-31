/** Jest uses this instead of the real package in every test: emails are kept
 * here and never sent. */
export interface SentEmail {
  to: string;
  subject: string;
  html: string;
}

export const sentEmails: SentEmail[] = [];

export class Resend {
  emails = {
    send: async (email: SentEmail) => {
      sentEmails.push(email);
      return { data: { id: `email-${sentEmails.length}` }, error: null };
    },
  };
}
