/* eslint-disable no-console */
import bcrypt from "bcryptjs";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";

async function main() {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  const password = await rl.question("New admin password: ");
  rl.close();

  if (!password || password.length < 8) {
    console.error("Password must be at least 8 characters.");
    process.exit(1);
  }

  const hash = await bcrypt.hash(password, 12);
  console.log("\nAdd this to your .env file:\n");
  console.log(`ADMIN_PASSWORD_HASH=${hash}`);
}

main();
