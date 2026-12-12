-- Local simulations only. Never apply this to the platform or production DB.
CREATE TABLE IF NOT EXISTS studio_access_batches (
  launch_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  request_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  command TEXT NOT NULL,
  receipt TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  PRIMARY KEY (launch_id, version),
  UNIQUE (launch_id, request_id)
) STRICT;

CREATE TABLE IF NOT EXISTS studio_access_wallets (
  launch_id TEXT NOT NULL,
  wallet TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'clear' CHECK (status IN ('clear','held','excluded')),
  curated INTEGER NOT NULL DEFAULT 0 CHECK (curated IN (0,1)),
  holder INTEGER NOT NULL DEFAULT 0 CHECK (holder IN (0,1)),
  funded INTEGER NOT NULL DEFAULT 0 CHECK (funded IN (0,1)),
  PRIMARY KEY (launch_id, wallet),
  CHECK (funded = 0 OR status = 'clear')
) STRICT;

CREATE TABLE IF NOT EXISTS studio_access_cards (
  launch_id TEXT NOT NULL,
  asset TEXT NOT NULL,
  wallet TEXT NOT NULL,
  anchor INTEGER NOT NULL CHECK (anchor > 0),
  minted_at INTEGER NOT NULL,
  observed_at INTEGER NOT NULL,
  slot INTEGER NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0,1)),
  spent_by TEXT,
  PRIMARY KEY (launch_id, asset),
  FOREIGN KEY (launch_id, wallet) REFERENCES studio_access_wallets(launch_id, wallet)
) STRICT;
CREATE INDEX IF NOT EXISTS studio_access_by_owner
  ON studio_access_cards(launch_id, wallet, active, spent_by);

CREATE TABLE IF NOT EXISTS studio_access_ranks (
  launch_id TEXT NOT NULL,
  wallet TEXT NOT NULL,
  rank INTEGER NOT NULL CHECK (rank > 0),
  meme TEXT NOT NULL,
  score_quarters INTEGER NOT NULL,
  qualified_at_ms INTEGER NOT NULL,
  PRIMARY KEY (launch_id, wallet),
  UNIQUE (launch_id, rank)
) STRICT;
