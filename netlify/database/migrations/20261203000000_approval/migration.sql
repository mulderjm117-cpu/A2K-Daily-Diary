-- Sign-ups wait for an admin's approval before they can see anything.
-- Everyone who already has an account is approved (DEFAULT TRUE).
ALTER TABLE users ADD COLUMN approved BOOLEAN NOT NULL DEFAULT TRUE;

-- Wrong-PIN attempts per name: after 5 within 15 minutes, that name is locked for 15 minutes.
CREATE TABLE login_failures (
  id         SERIAL PRIMARY KEY,
  name_lower VARCHAR(100) NOT NULL,
  failed_at  TIMESTAMP NOT NULL
);
CREATE INDEX login_failures_name ON login_failures (name_lower, failed_at);
