const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

let dbPath = process.env.DB_PATH;
if (dbPath) {
  if (dbPath.startsWith('./server/') && process.cwd().endsWith('/server')) {
    dbPath = '.' + dbPath.slice(8);
  }
  dbPath = path.resolve(process.cwd(), dbPath);
} else {
  dbPath = path.resolve(__dirname, 'rescue.db');
}
const DB_PATH = dbPath;

const DEFAULT_CITY_ZONE_ID = 'bengaluru-01';

let db = null;

function migrateListingsSchema(database) {
  const table = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'listings'")
    .get();
  if (!table) return false;

  const columns = database.prepare('PRAGMA table_info(listings)').all();
  let migrated = false;
  if (!columns.some((col) => col.name === 'city_zone_id')) {
    database.exec(`ALTER TABLE listings ADD COLUMN city_zone_id TEXT NOT NULL DEFAULT '${DEFAULT_CITY_ZONE_ID}'`);
    migrated = true;
  }
  database.exec('CREATE INDEX IF NOT EXISTS idx_listings_city_zone_id ON listings(city_zone_id)');
  return migrated;
}

function ensureMigrations(database) {
  const columns = database.pragma('table_info(listings)');
  if (!columns.some((col) => col.name === 'photo_data_url')) {
    database.exec('ALTER TABLE listings ADD COLUMN photo_data_url TEXT');
  }
}

function getDb() {
  if (db) return db;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new Database(DB_PATH);
  db.pragma('foreign_keys = ON');
  // Migrate pre-existing listings tables before schema.sql creates idx_listings_city_zone_id.
  migrateListingsSchema(db);
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  ensureMigrations(db);
  return db;
}

module.exports = { getDb, migrateListingsSchema, DEFAULT_CITY_ZONE_ID };
