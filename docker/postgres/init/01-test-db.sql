-- Runs once, on the first start with an empty data volume (postgres image entrypoint), as
-- POSTGRES_USER. Creates the separate test database used by `bun run test:db` (ADR 0006).
-- The name must end in `_test`: the test helper refuses any other database.
CREATE DATABASE agent_studio_test;
