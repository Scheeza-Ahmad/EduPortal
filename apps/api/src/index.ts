import 'dotenv/config';
import { app } from './app';
import { startJobs } from './jobs';

const PORT = process.env.PORT ?? 4000;

app.listen(PORT, () => {
  console.log(`EduPortal API listening on port ${PORT}`);
  startJobs();
});
