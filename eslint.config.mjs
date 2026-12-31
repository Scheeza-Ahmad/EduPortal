import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// For the API and the browser tests. The web app has its own config.
export default tseslint.config(
  { ignores: ['**/dist/', '**/node_modules/', '**/playwright-report/', '**/test-results/', 'apps/web/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      // `_name` marks a value that is deliberately unused, e.g. the password
      // pulled out of a user object before it is sent back.
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  }
);
