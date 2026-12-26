// Fails a harness script that stalls instead of letting it hang. Import it for
// its side effect; HARNESS_TIMEOUT_MS changes the limit.
import { basename } from 'node:path';

const limit = Number(process.env.HARNESS_TIMEOUT_MS ?? 900_000);
setTimeout(() => {
  console.log(
    `FAIL ${basename(process.argv[1] ?? 'harness')}: timed out after ${limit} ms`,
  );
  process.exit(1);
}, limit).unref();
