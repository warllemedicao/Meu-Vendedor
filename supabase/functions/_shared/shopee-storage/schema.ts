export const schema = [
  `CREATE TABLE IF NOT EXISTS catalog_feeds (
    connection_id TEXT NOT NULL, datafeed_id TEXT NOT NULL, reference_id TEXT NOT NULL,
    mode TEXT NOT NULL, feed_day TEXT NOT NULL, next_offset INTEGER NOT NULL DEFAULT 0,
    last_page_hash TEXT, completed_at TEXT, PRIMARY KEY(connection_id,datafeed_id)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS catalog_generations (
    connection_id TEXT NOT NULL, reference_id TEXT NOT NULL, generation TEXT NOT NULL,
    feed_day TEXT NOT NULL, PRIMARY KEY(connection_id,reference_id)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS catalog_memberships (
    id INTEGER PRIMARY KEY, connection_id TEXT NOT NULL, reference_id TEXT NOT NULL,
    generation TEXT NOT NULL, shop_id TEXT NOT NULL, item_id TEXT NOT NULL, feed_day TEXT NOT NULL,
    content TEXT NOT NULL CHECK(json_valid(content)),
    photos INTEGER GENERATED ALWAYS AS (coalesce(json_array_length(content,'$.photos'),0)) STORED,
    has_description INTEGER GENERATED ALWAYS AS (json_type(content,'$.description') IS NOT NULL) STORED,
    has_technical INTEGER GENERATED ALWAYS AS (json_type(content,'$.attributes') IS NOT NULL) STORED,
    UNIQUE(connection_id,reference_id,generation,shop_id,item_id)
  )`,
  `CREATE INDEX IF NOT EXISTS catalog_identity ON catalog_memberships(connection_id,shop_id,item_id)`,
  `CREATE INDEX IF NOT EXISTS catalog_cursor ON catalog_memberships(connection_id,shop_id,item_id,feed_day DESC,id DESC)`,
  `CREATE TABLE IF NOT EXISTS catalog_categories (
    connection_id TEXT NOT NULL, category_id TEXT NOT NULL, photos INTEGER NOT NULL, shop_id TEXT NOT NULL, item_id TEXT NOT NULL,
    membership_id INTEGER NOT NULL, PRIMARY KEY(connection_id,category_id,photos,shop_id,item_id,membership_id)
  ) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS catalog_category_membership ON catalog_categories(membership_id)`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS catalog_search USING fts5(scope, terms, tokenize='unicode61 remove_diacritics 2')`,
  `CREATE TRIGGER IF NOT EXISTS catalog_insert AFTER INSERT ON catalog_memberships BEGIN
    INSERT INTO catalog_search(rowid,scope,terms) VALUES(new.id,replace(new.connection_id,'-',''),
      coalesce(json_extract(new.content,'$.title'),''));
    INSERT OR IGNORE INTO catalog_categories SELECT new.connection_id,json_extract(c.value,'$.id'),min(new.photos,2),new.shop_id,new.item_id,new.id
      FROM json_each(new.content,'$.categories') c WHERE json_extract(c.value,'$.id') IS NOT NULL;
  END`,
  `CREATE TRIGGER IF NOT EXISTS catalog_update AFTER UPDATE OF content ON catalog_memberships WHEN new.content <> old.content BEGIN
    UPDATE catalog_search SET terms=coalesce(json_extract(new.content,'$.title'),'')
      WHERE rowid=new.id;
    DELETE FROM catalog_categories WHERE membership_id=old.id;
    INSERT OR IGNORE INTO catalog_categories SELECT new.connection_id,json_extract(c.value,'$.id'),min(new.photos,2),new.shop_id,new.item_id,new.id
      FROM json_each(new.content,'$.categories') c WHERE json_extract(c.value,'$.id') IS NOT NULL;
  END`,
  `CREATE TRIGGER IF NOT EXISTS catalog_delete AFTER DELETE ON catalog_memberships BEGIN
    DELETE FROM catalog_search WHERE rowid=old.id;
    DELETE FROM catalog_categories WHERE membership_id=old.id;
  END`,
  `CREATE VIEW IF NOT EXISTS catalog_active AS SELECT m.* FROM catalog_memberships m JOIN catalog_generations g
    ON g.connection_id=m.connection_id AND g.reference_id=m.reference_id AND g.generation=m.generation`,
  `CREATE TABLE IF NOT EXISTS catalog_objects (
    key TEXT PRIMARY KEY, connection_id TEXT NOT NULL, datafeed_id TEXT NOT NULL, page_offset INTEGER NOT NULL,
    bytes INTEGER NOT NULL, digest TEXT NOT NULL, accepted INTEGER NOT NULL, rejected INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(connection_id,datafeed_id,page_offset)
  ) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS catalog_object_hash ON catalog_objects(connection_id,datafeed_id,digest)`,
  `CREATE TABLE IF NOT EXISTS catalog_detail_objects (
    connection_id TEXT NOT NULL, shop_id TEXT NOT NULL, item_id TEXT NOT NULL,
    generation TEXT NOT NULL, reference_id TEXT NOT NULL, key TEXT NOT NULL,
    bytes INTEGER NOT NULL, digest TEXT NOT NULL, block_offset INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(connection_id,shop_id,item_id,generation,reference_id)
  ) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS catalog_detail_lookup ON catalog_detail_objects(connection_id,shop_id,item_id)`,
  `CREATE TABLE IF NOT EXISTS catalog_detail_blocks (
    key TEXT PRIMARY KEY, connection_id TEXT NOT NULL, bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS catalog_detail_key ON catalog_detail_objects(key)`,
  `CREATE TABLE IF NOT EXISTS catalog_usage (
    month TEXT PRIMARY KEY, rows_read INTEGER NOT NULL DEFAULT 0, rows_written INTEGER NOT NULL DEFAULT 0,
    r2_class_a INTEGER NOT NULL DEFAULT 0, r2_class_b INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID`,
];
