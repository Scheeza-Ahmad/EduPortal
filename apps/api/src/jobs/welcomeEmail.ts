import { sendEmail } from '../utils/mailer';
import { prisma } from '../utils/prisma';
import { createPasswordCode } from '../utils/resetCode';
import { emailLayout, emailSection, emailStat, escapeHtml } from '../utils/emailTemplate';

type WelcomeRole = 'school_admin' | 'teacher' | 'student' | 'parent' | 'finance' | 'coordinator';

const ROLE_LABELS: Record<WelcomeRole, string> = {
  school_admin: 'School Administrator',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent',
  finance: 'Finance Officer',
  coordinator: 'Wing Coordinator',
};

const GETTING_STARTED_TIPS: Record<WelcomeRole, string> = {
  school_admin: 'Start by adding teachers and classes.',
  teacher: 'Check your assigned subjects and create activities.',
  student: 'View your timetable and upcoming assignments.',
  parent: "Monitor your child's progress and attendance.",
  finance: 'Set up fee structures and start tracking payments.',
  coordinator: "Review your wing's teacher activity and monthly reports from your dashboard.",
};

const SETUP_CODE_DAYS = 7;

interface SendWelcomeEmailInput {
  name: string;
  email: string;
  role: WelcomeRole;
  schoolName: string;
  /** False for an existing account that only got a new role (it already has a password). */
  includeSetupCode?: boolean;
}

/**
 * Not a cron job — called directly from account-creation controllers.
 *
 * The email never contains a password (emails sit in inboxes forever). A new
 * account gets a one-time 6-digit code instead, valid for 7 days, to choose
 * its own password; the admin can also hand out the temporary password.
 * Accounts with a made-up address (bulk import) get no email at all.
 */
export async function sendWelcomeEmail({
  name,
  email,
  role,
  schoolName,
  includeSetupCode = true,
}: SendWelcomeEmailInput): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true, email: true, noEmail: true },
  });
  if (!user || user.noEmail) return;

  const frontend = process.env.FRONTEND_URL ?? '';
  const loginUrl = `${frontend}/login`;
  const setupCode = includeSetupCode ? await createPasswordCode(user.id, SETUP_CODE_DAYS * 24 * 60) : null;
  const setupUrl = `${frontend}/login?setup=${encodeURIComponent(user.email)}`;
  const passwordHtml = setupCode
    ? emailSection(
        'Set your password',
        `<p style="margin:4px 0;font-size:13px;color:#52514e;">Your one-time code is</p>
         <p style="margin:8px 0;font-size:24px;font-weight:600;letter-spacing:4px;">${setupCode}</p>
         <p style="margin:4px 0;font-size:13px;color:#52514e;">
           <a href="${escapeHtml(setupUrl)}" style="color:#2a78d6;">Open EduPortal to set your password</a>
           and enter this code. It works once and expires in ${SETUP_CODE_DAYS} days.
           Your administrator can also give you a temporary password.
         </p>`
      )
    : '';

  const bodyHtml = `
    <h2 style="margin:0 0 4px;font-size:18px;">Welcome to EduPortal, ${escapeHtml(name)}!</h2>
    <p style="margin:4px 0 20px;font-size:13px;color:#52514e;">Your account has been created.</p>
    ${emailSection(
      'Account Details',
      `${emailStat('Role', ROLE_LABELS[role])}
       ${emailStat('School', schoolName)}
       ${emailStat('Login', user.email)}`
    )}
    ${passwordHtml}
    <p style="margin:16px 0;font-size:13px;">
      <a href="${loginUrl}" style="color:#2a78d6;">Sign in at ${loginUrl}</a>
    </p>
    ${emailSection('Getting Started', `<p style="margin:4px 0;font-size:13px;color:#52514e;">${GETTING_STARTED_TIPS[role]}</p>`)}
  `;

  await sendEmail({
    to: user.email,
    subject: 'Welcome to EduPortal — Your account is ready',
    html: emailLayout({
      title: 'Account Created',
      bodyHtml,
      footerText: 'If you have questions, contact your school administrator.',
    }),
  });
}
