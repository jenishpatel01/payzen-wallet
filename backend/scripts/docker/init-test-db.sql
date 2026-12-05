-- Runs once, when the Compose Postgres volume is first created.
-- A separate database for the integration tests, so they never touch payzen_dev.
CREATE DATABASE payzen_test OWNER payzen;
