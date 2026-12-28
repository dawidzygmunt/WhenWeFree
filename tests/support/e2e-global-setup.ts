import { Client } from "pg";
import { E2E_DATABASE_URL, migrate } from "./database";

export default async function setup() {
  migrate(E2E_DATABASE_URL);
  const client = new Client({ connectionString: E2E_DATABASE_URL });
  await client.connect();
  await client.query('TRUNCATE "User" CASCADE');
  await client.end();
}
