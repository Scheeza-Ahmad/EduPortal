import { execFileSync } from 'child_process';
import path from 'path';

it('the migrations make exactly the tables of schema.prisma', () => {
  // Fails when schema.prisma was changed without `npm run prisma:migrate`.
  const diff = execFileSync(
    process.execPath,
    [
      require.resolve('prisma/build/index.js'), 'migrate', 'diff',
      '--from-url', process.env.DATABASE_URL as string,
      '--to-schema-datamodel', 'prisma/schema.prisma',
      '--script',
    ],
    { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }
  );
  expect(diff.trim()).toBe('-- This is an empty migration.');
});
