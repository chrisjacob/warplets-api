-- Dedicated loopback database. No connection to the wallet or eligibility stores.
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=1500;
CREATE TABLE IF NOT EXISTS people(
 id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, provider TEXT NOT NULL,
 stats TEXT NOT NULL, wallet TEXT UNIQUE, linked INTEGER, recovered INTEGER, settings TEXT NOT NULL,
 deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS proof_history(
 person TEXT, wallet TEXT, at INTEGER, evidence TEXT UNIQUE, PRIMARY KEY(person,at)
);
CREATE TABLE IF NOT EXISTS entitlement(
 week INTEGER, asset TEXT, person TEXT NOT NULL, firstPost TEXT NOT NULL, PRIMARY KEY(week,asset)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS wallets(id TEXT PRIMARY KEY, positions TEXT, sinceTime INTEGER);
CREATE TABLE IF NOT EXISTS cards(id TEXT PRIMARY KEY, owner TEXT, level INTEGER, active INTEGER);
CREATE INDEX IF NOT EXISTS card_ownership ON cards(owner,active,level DESC,id);
CREATE TABLE IF NOT EXISTS relations(person TEXT, other TEXT, kind TEXT, PRIMARY KEY(person,kind,other)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS posts(
 id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id), original INTEGER NOT NULL,
 at INTEGER NOT NULL, revision INTEGER, parent TEXT, body TEXT NOT NULL, copies TEXT NOT NULL,
 candidate TEXT NOT NULL, fingerprint TEXT NOT NULL, removed INTEGER NOT NULL DEFAULT 0,
 likes INTEGER DEFAULT 0, views INTEGER DEFAULT 0, replies INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS stream ON posts(removed,at DESC,id);
CREATE INDEX IF NOT EXISTS profile_stream ON posts(person,removed,at DESC,id);
CREATE INDEX IF NOT EXISTS thread ON posts(parent,removed,at DESC,id);
CREATE INDEX IF NOT EXISTS fingerprints ON posts(fingerprint,removed);
CREATE TABLE IF NOT EXISTS topics(tag TEXT, post TEXT, at INTEGER, PRIMARY KEY(tag,post)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS topic_stream ON topics(tag,at DESC,post);
CREATE TABLE IF NOT EXISTS revisions(
 post TEXT, revision INTEGER, at INTEGER, author TEXT, native TEXT, notice TEXT, evidence TEXT, hash TEXT,
 PRIMARY KEY(post,revision)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS slots(person TEXT, post TEXT, day INTEGER, PRIMARY KEY(person,post)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS day_slots ON slots(person,day);
CREATE TABLE IF NOT EXISTS standings(
 period TEXT, start INTEGER, person TEXT, score REAL, ai INTEGER, originality INTEGER, at INTEGER,
 post TEXT, entry TEXT, PRIMARY KEY(period,start,person)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS leaders ON standings(period,start,score DESC,ai DESC,originality DESC,at,post);
CREATE TABLE IF NOT EXISTS reactions(
 post TEXT, revision INTEGER, kind TEXT, person TEXT, at INTEGER, PRIMARY KEY(post,revision,kind,person)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS moderation(
 id TEXT PRIMARY KEY, person TEXT, at INTEGER, action TEXT, reason TEXT, policy TEXT, payload TEXT
);
CREATE INDEX IF NOT EXISTS moderation_person ON moderation(person,at DESC);
CREATE INDEX IF NOT EXISTS moderation_queue ON moderation(action,at);
CREATE TABLE IF NOT EXISTS inbox(
 id INTEGER PRIMARY KEY, person TEXT, kind TEXT, target TEXT, label TEXT, at INTEGER,
 seen INTEGER DEFAULT 0, deliveries TEXT, receipt TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS inbox_person ON inbox(person,at DESC,id DESC);
CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY, owner TEXT, png BLOB, at INTEGER);
CREATE INDEX IF NOT EXISTS image_owner ON images(owner,at);
CREATE TABLE IF NOT EXISTS attachments(post TEXT, image TEXT, PRIMARY KEY(post,image)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS image_visibility ON attachments(image,post);
CREATE TABLE IF NOT EXISTS community_counts(
 day INTEGER, metric TEXT, segment TEXT, total INTEGER, PRIMARY KEY(day,metric,segment)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS history(person TEXT PRIMARY KEY, ledger TEXT);
CREATE TABLE IF NOT EXISTS evidence(key TEXT PRIMARY KEY, value TEXT);
CREATE INDEX IF NOT EXISTS moderation_time ON moderation(at);
CREATE INDEX IF NOT EXISTS topics_post ON topics(post);
CREATE INDEX IF NOT EXISTS reply_creator ON posts(parent,person,removed,at);
-- Replacement response points when a credited author no longer qualifies.
-- Older local responses predate revision binding and belong to revision 1.
CREATE INDEX IF NOT EXISTS meaningful_replies
  ON posts(parent,coalesce(json_extract(candidate,'$.parentRevision'),1),at,id)
  WHERE removed=0 AND parent IS NOT NULL AND json_extract(candidate,'$.meaningful')=1;
CREATE INDEX IF NOT EXISTS inbox_unread ON inbox(person,seen);
CREATE INDEX IF NOT EXISTS moderation_visible_v2 ON moderation(person,at DESC) WHERE action IN ('hold','queued','block','report','correct','reviewed','escalated');

CREATE TABLE IF NOT EXISTS attribution(
  post TEXT PRIMARY KEY, shares INTEGER DEFAULT 0, visits INTEGER DEFAULT 0, joins INTEGER DEFAULT 0
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS inbox_page ON inbox(person,id DESC);
