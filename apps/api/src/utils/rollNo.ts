/** Roll numbers are text in the database, which sorts "10" before "2". */
export function byRollNo(a: { rollNo: string }, b: { rollNo: string }): number {
  return a.rollNo.localeCompare(b.rollNo, 'en', { numeric: true });
}
