import { day, expect, PASSWORD, signIn, test } from './support';

test('homework: the teacher gives it, the student hands it in, the grade comes back', async ({ page, browser }) => {
  await signIn(page, 'teacher');
  await page.waitForURL('**/teacher');
  await page.goto('/teacher/activities');
  await page.getByRole('button', { name: 'Add Activity' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Subject').click();
  await page.getByRole('option', { name: /Math/ }).click();
  await form.getByLabel('Title').fill('Fractions homework');
  await form.getByLabel('Due Date').fill(`${day(3)}T18:00`);
  await form.getByLabel('Total Marks').fill('20');
  if (await form.getByLabel(/Save as draft/).isChecked()) await form.getByLabel(/Save as draft/).uncheck();
  await form.getByRole('button', { name: 'Create Activity' }).click();
  const activity = page.getByRole('row', { name: /Fractions homework/ });
  await expect(activity).toBeVisible();

  const student = await (await browser.newContext()).newPage();
  await signIn(student, 'student');
  await student.waitForURL('**/student');
  await student.goto('/student/activities');
  const homework = student.getByRole('row', { name: /Fractions homework/ });
  await homework.getByRole('button', { name: 'Submit' }).click();
  await student.getByLabel(/Written Answer/).fill('One half and one quarter make three quarters.');
  await student.getByRole('dialog').getByRole('button', { name: 'Submit' }).click();
  await expect(homework.getByText('Submitted', { exact: true })).toBeVisible();

  await activity.getByRole('link').first().click();
  await page.waitForURL('**/submissions');
  await page.getByRole('row', { name: /Hamza Tariq/ }).getByRole('button', { name: 'Grade' }).click();
  await page.getByLabel(/Marks/).fill('18');
  await page.getByRole('button', { name: 'Save Grade' }).click();
  await expect(page.getByRole('row', { name: /Hamza Tariq/ }).getByRole('button', { name: 'Edit Grade' })).toBeVisible();

  await student.reload();
  await expect(homework.getByText('18 / 20')).toBeVisible();
});

test('attendance: what the class teacher marks is what the page shows later', async ({ page }) => {
  await signIn(page, 'teacher');
  await page.waitForURL('**/teacher');
  await page.goto('/teacher/attendance');
  await page.getByRole('button', { name: 'Mark All Present' }).click();
  const fatima = page.getByRole('row', { name: /Fatima Noor/ }).first();
  await fatima.getByRole('button', { name: 'Absent' }).click();
  await page.getByRole('button', { name: 'Save Attendance' }).click();
  await expect(page.getByText(/Attendance saved/i)).toBeVisible();

  const answer = page.waitForResponse((res) => /\/attendance\/[^/]+\/\d{4}-/.test(res.url()) && res.request().method() === 'GET');
  await page.reload();
  const saved = JSON.stringify(await (await answer).json());
  expect(saved.match(/"status":"\w+"/g)?.sort()).toEqual(['"status":"absent"', '"status":"present"']);
});

test('fees: billed, paid with a receipt, and the student sees it', async ({ page, browser }) => {
  const month = day().slice(0, 7);
  await signIn(page, 'finance');
  await page.waitForURL('**/finance');
  await page.goto('/finance/fee-structure');
  await page.getByRole('button', { name: 'New Fee Structure' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Class').click();
  await page.getByRole('option', { name: 'Class 5', exact: true }).click();
  await form.getByLabel('Month/Year').fill(month);
  await form.getByLabel(/Base Fee/).fill('4500');
  await form.getByLabel('Due Date').fill(day(7));
  await form.getByRole('button', { name: 'Create Fee Structure' }).click();
  await expect(form).toBeHidden();

  await page.goto('/finance/student-fees');
  await page.getByLabel('Month/Year').fill(month);
  const fee = page.getByRole('row', { name: /Hamza Tariq/ });
  await fee.getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByRole('dialog').getByText('PKR 4,500').first()).toBeVisible();
  await page.getByRole('button', { name: 'Record Payment' }).click();
  await expect(page.getByText('Payment Receipt')).toBeVisible();
  await expect(page.getByRole('dialog').getByText(/RCP-\d{4}-/).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fee.getByText('Fully Paid')).toBeVisible();

  const student = await (await browser.newContext()).newPage();
  await signIn(student, 'student');
  await student.waitForURL('**/student');
  await student.goto('/student/fees');
  await expect(student.getByRole('row', { name: /paid/i }).first()).toContainText('4,500');
});

test('new school: the super admin opens it and gives it an admin', async ({ page, browser }) => {
  await signIn(page, 'super');
  await page.waitForURL('**/super-admin');
  await page.goto('/super-admin/schools');
  await page.getByRole('button', { name: 'Add School' }).click();
  await page.getByLabel('Name').fill('City Grammar');
  await page.getByLabel('City').fill('Lahore');
  await page.getByRole('dialog').locator('button[type=submit]').click();
  await page.getByRole('row', { name: /City Grammar/ }).getByRole('button', { name: 'Assign Admin' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Name').fill('Sana Malik');
  await form.getByLabel('Email').fill('new-admin@e2e.test');
  await form.getByLabel('Password').fill(PASSWORD);
  await form.getByRole('button', { name: 'Create & Assign' }).click();
  await expect(form).toBeHidden();

  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, 'new-admin');
  await admin.waitForURL('**/admin');
  await expect(admin.locator('main h1')).toBeVisible();
});

test('new student: added by the admin, chooses an own password at the first sign-in', async ({ page, browser }) => {
  await signIn(page, 'admin');
  await page.waitForURL('**/admin');
  await page.goto('/admin/students-classes');
  await page.getByRole('button', { name: 'Add Student' }).first().click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Name').fill('Zainab Ali');
  await form.getByLabel(/^Email/).fill('zainab@e2e.test');
  await form.getByLabel(/^Password/).fill(PASSWORD);
  await form.getByLabel('Class').click();
  await page.getByRole('option').first().click();
  await form.getByLabel('Roll No').fill('30');
  await form.locator('button[type=submit]').click();
  await expect(form).toBeHidden();

  const student = await (await browser.newContext()).newPage();
  await signIn(student, 'zainab');
  await student.waitForURL('**/change-password');
  await student.getByLabel('Temporary password').fill(PASSWORD);
  await student.getByLabel('New password', { exact: true }).fill('My-own-pass1');
  await student.getByLabel('Confirm new password').fill('My-own-pass1');
  await student.getByRole('button', { name: 'Save new password' }).click();
  await student.waitForURL('**/student');
  await expect(student.locator('main h1')).toBeVisible();
});
