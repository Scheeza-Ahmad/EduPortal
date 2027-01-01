/** Where the API is. Empty means: on the website's own address, as on Vercel. */
export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:4000');
