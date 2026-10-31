-- Runs once when the development Postgres volume is first created.
-- Creates the database used by the automated e2e tests.
CREATE DATABASE rnp_test OWNER rnp;
