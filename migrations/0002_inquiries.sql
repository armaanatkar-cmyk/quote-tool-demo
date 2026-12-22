-- Imported inquiries. Intake content refreshes in place; read, star and archive stay local.
CREATE TABLE IF NOT EXISTS inquiries(id TEXT PRIMARY KEY,source TEXT NOT NULL,receivedAt TEXT NOT NULL,data TEXT NOT NULL,isRead INTEGER NOT NULL DEFAULT 0,isStarred INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'inbox');
