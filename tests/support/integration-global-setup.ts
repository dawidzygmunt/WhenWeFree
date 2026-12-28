import { migrate, TEST_DATABASE_URL } from "./database";

export default function setup() {
  migrate(TEST_DATABASE_URL);
}
