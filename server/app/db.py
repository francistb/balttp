import os
import sqlite3
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

DATA_DIR = Path(os.environ.get("BALTTP_DATA") or Path(__file__).resolve().parents[1] / "data")
DB_PATH = DATA_DIR / "balttp.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  token_hash TEXT NOT NULL UNIQUE,
  is_admin INTEGER NOT NULL DEFAULT 0,
  rom_ok INTEGER NOT NULL DEFAULT 0,
  prefs TEXT NOT NULL DEFAULT '{}',
  created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS invites (
  code TEXT PRIMARY KEY,
  created_by INTEGER,
  created REAL NOT NULL,
  expires REAL NOT NULL,
  used_by INTEGER
);
CREATE TABLE IF NOT EXISTS rooms (
  code TEXT PRIMARY KEY,
  doc TEXT NOT NULL,
  updated REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS saves (
  code TEXT NOT NULL,
  pid INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  data BLOB NOT NULL,
  updated REAL NOT NULL,
  PRIMARY KEY (code, pid)
);
CREATE TABLE IF NOT EXISTS members (
  profile_id INTEGER NOT NULL,
  code TEXT NOT NULL,
  pid INTEGER NOT NULL,
  PRIMARY KEY (profile_id, code)
);
"""


class DB:
    def __init__(self, path: Optional[Path] = None):
        path = Path(path or DB_PATH)
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.executescript(SCHEMA)
        self.lock = threading.RLock()

    def run(self, sql: str, args: tuple = ()) -> sqlite3.Cursor:
        with self.lock:
            cur = self.conn.execute(sql, args)
            self.conn.commit()
            return cur

    def all(self, sql: str, args: tuple = ()) -> List[Dict[str, Any]]:
        with self.lock:
            return [dict(r) for r in self.conn.execute(sql, args).fetchall()]

    def one(self, sql: str, args: tuple = ()) -> Optional[Dict[str, Any]]:
        rows = self.all(sql, args)
        return rows[0] if rows else None
