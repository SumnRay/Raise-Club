ALTER TABLE users ADD COLUMN avatar_id INTEGER NOT NULL DEFAULT 0 CHECK(avatar_id BETWEEN 0 AND 3);
CREATE TABLE rooms (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('holdem','omaha')),
 capacity INTEGER NOT NULL CHECK(capacity BETWEEN 2 AND 6), created_at INTEGER NOT NULL
);
CREATE INDEX rooms_mode_created ON rooms(mode, created_at DESC);
CREATE TABLE room_members (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, joined_at INTEGER NOT NULL
);
CREATE INDEX room_members_room ON room_members(room_id, joined_at, user_id);
