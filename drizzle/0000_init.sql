CREATE TABLE IF NOT EXISTS word_counters (
  word         TEXT PRIMARY KEY,
  last_number  INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0)
);

CREATE TABLE IF NOT EXISTS username_reservations (
  id                TEXT PRIMARY KEY,
  username          TEXT NOT NULL,
  word              TEXT NOT NULL,
  seq_number        INTEGER NOT NULL CHECK (seq_number >= 1),
  pin_hash          TEXT,
  draft_session_id  TEXT,
  status            TEXT NOT NULL
                    CHECK (status IN ('RESERVED', 'CONFIRMED', 'EXPIRED')),
  expires_at        INTEGER NOT NULL,
  released_at       INTEGER,
  created_at        INTEGER NOT NULL,
  CHECK (
    (status = 'RESERVED' AND pin_hash IS NOT NULL AND draft_session_id IS NOT NULL)
    OR
    (status IN ('EXPIRED', 'CONFIRMED') AND pin_hash IS NULL AND draft_session_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reservations_active_username
  ON username_reservations(username)
  WHERE status = 'RESERVED';

CREATE INDEX IF NOT EXISTS idx_reservations_status_expires
  ON username_reservations(status, expires_at);

CREATE INDEX IF NOT EXISTS idx_reservations_word_expired
  ON username_reservations(word, seq_number)
  WHERE status = 'EXPIRED';

CREATE TABLE IF NOT EXISTS users (
  id               TEXT PRIMARY KEY,
  username         TEXT NOT NULL UNIQUE,
  word             TEXT NOT NULL,
  seq_number       INTEGER NOT NULL CHECK (seq_number >= 1),
  pin_hash         TEXT NOT NULL,
  failed_attempts  INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until     INTEGER,
  created_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS boards (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  share_slug  TEXT NOT NULL UNIQUE,
  is_public   INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0, 1)),
  theme       TEXT NOT NULL DEFAULT 'default',
  cols        INTEGER NOT NULL DEFAULT 7 CHECK (cols BETWEEN 1 AND 20),
  rows        INTEGER NOT NULL DEFAULT 5 CHECK (rows BETWEEN 1 AND 20),
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_boards_user_id ON boards(user_id);

CREATE TABLE IF NOT EXISTS tiles (
  id          TEXT PRIMARY KEY,
  board_id    TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title       TEXT NOT NULL DEFAULT '',
  url         TEXT NOT NULL,
  icon_type   TEXT NOT NULL DEFAULT 'favicon'
              CHECK (icon_type IN ('favicon', 'emoji', 'letter', 'url')),
  icon_value  TEXT NOT NULL DEFAULT '',
  color       TEXT NOT NULL DEFAULT '#334155',
  row_index   INTEGER NOT NULL CHECK (row_index >= 0),
  col_index   INTEGER NOT NULL CHECK (col_index >= 0),
  position    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_tiles_board_id ON tiles(board_id);
