  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY, student TEXT NOT NULL, date TEXT NOT NULL,
    mode TEXT NOT NULL, input TEXT NOT NULL, output TEXT NOT NULL, review TEXT
  );
  CREATE INDEX IF NOT EXISTS records_student ON records(student,date);
  CREATE TABLE IF NOT EXISTS observation_sessions (
    id TEXT PRIMARY KEY, student TEXT NOT NULL, organism TEXT NOT NULL,
    first TEXT NOT NULL, latest TEXT NOT NULL, latest_turn TEXT, finished INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS observation_checks (
    activity TEXT NOT NULL, kind TEXT NOT NULL, notes TEXT NOT NULL,
    PRIMARY KEY(activity,kind)
  );
  CREATE TABLE IF NOT EXISTS learners (
    student TEXT PRIMARY KEY, login TEXT UNIQUE NOT NULL, code_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS learner_sessions (
    token_hash TEXT PRIMARY KEY, student TEXT NOT NULL, expires INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS observation_sessions_student ON observation_sessions(student,organism);
