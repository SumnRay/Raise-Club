-- Keep the original avatar_id constraint intact. Adding a nullable column
-- preserves all sessions, balances, foreign keys and active poker games.
ALTER TABLE users ADD COLUMN portrait_id INTEGER CHECK(portrait_id BETWEEN 0 AND 6);
-- Keep latest active game/event snapshots bounded as the club accumulates hands.
CREATE INDEX IF NOT EXISTS poker_live_latest ON poker_games(room_id,active DESC,created_at DESC);
