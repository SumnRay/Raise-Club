CREATE TABLE poker_games (
 id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
 version INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL CHECK(active IN (0,1)),
 state TEXT NOT NULL CHECK(json_valid(state)), created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX poker_one_active ON poker_games(room_id) WHERE active=1;
CREATE INDEX poker_latest ON poker_games(room_id, created_at DESC);
-- D1 executes triggers and the statement atomically: reserve stacks exactly once.
CREATE TRIGGER poker_reserve BEFORE INSERT ON poker_games WHEN NEW.active=1 BEGIN
 SELECT CASE WHEN (SELECT count(*) FROM room_members WHERE room_id=NEW.room_id) != json_array_length(NEW.state,'$.players') OR EXISTS (
 SELECT 1 FROM json_each(NEW.state,'$.players') p WHERE NOT EXISTS(SELECT 1 FROM room_members m WHERE m.room_id=NEW.room_id AND m.user_id=json_extract(p.value,'$.id'))
 OR NOT EXISTS(SELECT 1 FROM users u WHERE u.id=json_extract(p.value,'$.id') AND u.balance>=json_extract(p.value,'$.stack')+json_extract(p.value,'$.committed'))
 ) THEN RAISE(ABORT,'poker_roster_or_balance') END;
 UPDATE users SET balance=balance-(SELECT json_extract(p.value,'$.stack')+json_extract(p.value,'$.committed') FROM json_each(NEW.state,'$.players') p WHERE json_extract(p.value,'$.id')=users.id)
 WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(NEW.state,'$.players'));
END;
CREATE TRIGGER poker_cashout AFTER UPDATE OF active ON poker_games WHEN OLD.active=1 AND NEW.active=0 BEGIN
 UPDATE users SET balance=balance+(SELECT json_extract(p.value,'$.stack') FROM json_each(NEW.state,'$.players') p WHERE json_extract(p.value,'$.id')=users.id)
 WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(NEW.state,'$.players'));
END;
CREATE TRIGGER poker_lock_join BEFORE INSERT ON room_members WHEN EXISTS(SELECT 1 FROM poker_games WHERE room_id=NEW.room_id AND active=1) BEGIN SELECT RAISE(ABORT,'poker_active'); END;
CREATE TRIGGER poker_lock_leave BEFORE DELETE ON room_members WHEN EXISTS(SELECT 1 FROM poker_games WHERE room_id=OLD.room_id AND active=1) BEGIN SELECT RAISE(ABORT,'poker_active'); END;
