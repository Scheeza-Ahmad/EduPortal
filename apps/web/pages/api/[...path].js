// The whole API (apps/api) runs inside the website, on the same address. One
// deploy, and the sign-in cookie never has to cross two sites.
//
// This only happens when the site is built for that: with `npm run dev` the
// website talks to the API on its own port (lib/api-url.ts).
import { app } from 'api';

export default app;

export const config = {
  api: {
    bodyParser: false, // Express reads the body itself
    externalResolver: true, // ...and sends the answer itself
  },
  maxDuration: 300, // the weekly backup and the monthly reports take a while
};
