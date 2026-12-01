-- Daily Diary tables. Netlify applies migrations automatically on each deploy.
-- To change the tables later, add a NEW migration folder; never edit this one after it has been deployed.

CREATE TABLE users (
  id        SERIAL PRIMARY KEY,
  name      VARCHAR(100) NOT NULL,
  pin_hash  VARCHAR(200) NOT NULL,
  is_admin  BOOLEAN NOT NULL DEFAULT FALSE,
  active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'utc')
);
CREATE UNIQUE INDEX users_name_ci ON users (lower(name));

-- One diary per user per day. data holds every section of the form (see config/diary.yaml).
-- status: draft (being filled in) -> submitted (signed off by the user; locked). Client signatures happen outside the app.
CREATE TABLE diaries (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date          DATE NOT NULL,
  data          JSONB NOT NULL DEFAULT '{}'::jsonb,
  status        VARCHAR(20) NOT NULL DEFAULT 'draft',
  submitted_at  TIMESTAMP,
  created_at    TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  updated_at    TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  UNIQUE (user_id, date)
);
CREATE INDEX ix_diaries_date ON diaries (date);
CREATE INDEX ix_diaries_status ON diaries (status);

-- Units people have added to the Unit drop-downs (e.g. "pallets"), offered to everyone from then on.
-- The standard units come from config/diary.yaml and aren't stored here.
CREATE TABLE units (
  id         SERIAL PRIMARY KEY,
  name       VARCHAR(40) NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'utc')
);
CREATE UNIQUE INDEX units_name_ci ON units (lower(name));
