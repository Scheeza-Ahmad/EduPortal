import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

const config = [
  { ignores: ['.next/', '.next-e2e/', 'next-env.d.ts'] },
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      // Pages load their data in an effect and show a skeleton meanwhile.
      // That is one extra render, not a mistake.
      'react-hooks/set-state-in-effect': 'off',
    },
  },
];

export default config;
