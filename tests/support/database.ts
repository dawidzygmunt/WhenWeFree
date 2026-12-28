import { execFileSync } from "node:child_process";

const SERVER = "postgresql://postgres:postgres@localhost:5433";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? `${SERVER}/whenwefree_test`;
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? `${SERVER}/whenwefree_e2e`;

/** The tests wipe the database, so refuse anything that is not clearly theirs. */
export function assertDisposable(url: string) {
  const name = new URL(url).pathname.slice(1);
  if (!/test|e2e/.test(name)) {
    throw new Error(
      `Refusing to run tests on database "${name}": its name must contain "test" or "e2e".`
    );
  }
}

/** Apply all migrations, creating the database when it does not exist. */
export function migrate(url: string) {
  assertDisposable(url);
  try {
    execFileSync("npx", ["prisma", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe",
    });
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(
      `Could not prepare the test database. Is it running? Try: npm run db:test:up\n${stdout}${stderr}`
    );
  }
}
