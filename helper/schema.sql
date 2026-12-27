-- Schema v1, derived from FYP 1 Tables 3-14–3-16. Independent tables. No profile.
CREATE TABLE IF NOT EXISTS user_settings (
 setting_key TEXT PRIMARY KEY,
 setting_value TEXT NOT NULL,
 updated_at DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS detection_rules (
 rule_id INTEGER PRIMARY KEY AUTOINCREMENT,
 label TEXT NOT NULL,
 pattern TEXT NOT NULL,
 rule_type TEXT NOT NULL CHECK(rule_type IN ('literal','keyword','regex')),
 enabled BOOLEAN NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 created_at DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS muted_domains (
 domain_id INTEGER PRIMARY KEY,
 domain TEXT UNIQUE NOT NULL,
 muted_until DATETIME
);
CREATE TABLE IF NOT EXISTS warning_events (
 event_id INTEGER PRIMARY KEY,
 event_time DATETIME NOT NULL,
 domain_hash TEXT,
 risk_level TEXT NOT NULL CHECK(risk_level IN ('low','moderate','high','critical')),
 category_counts TEXT NOT NULL,
 action_taken TEXT NOT NULL CHECK(action_taken IN ('details','integrity','reduce','cancel','continue')),
 processing_ms INTEGER NOT NULL CHECK(processing_ms >= 0)
);
