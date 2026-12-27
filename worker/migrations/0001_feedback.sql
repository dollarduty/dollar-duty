-- Feedback sent from Settings (worker/index.ts). Only these columns: never budget data.
CREATE TABLE feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  text TEXT NOT NULL,
  version TEXT NOT NULL,
  git_commit TEXT NOT NULL,
  built TEXT NOT NULL,
  device TEXT NOT NULL,
  home_screen INTEGER NOT NULL
);
