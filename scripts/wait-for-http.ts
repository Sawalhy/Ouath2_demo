const url = process.env.WAIT_FOR_URL || "http://app:3000/healthz";
const timeoutMs = Number(process.env.WAIT_FOR_TIMEOUT_MS || 60_000);
const intervalMs = Number(process.env.WAIT_FOR_INTERVAL_MS || 1_000);

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const start = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        console.log(`Ready: ${url}`);
        return;
      }
    } catch (error) {
      // ignore until timeout
    }

    if (Date.now() - start > timeoutMs) {
      console.error(`Timed out waiting for ${url}`);
      process.exit(1);
    }

    await sleep(intervalMs);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
