import "dotenv/config";
import { createApp } from "./app";
import { config } from "./lib/config";
import { prisma } from "./db";

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`auth-service listening on :${config.port}`);
});

async function shutdown() {
  await prisma.$disconnect();
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
