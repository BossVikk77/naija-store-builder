-- Customer accounts are optional. Every email here has been confirmed, by a link we sent or by Google.
CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,  -- always lower case
  password TEXT,               -- scrambled, never the real password. NULL for Google-only customers
  google_id TEXT UNIQUE,
  created_at INTEGER NOT NULL
);

-- Only a fingerprint of each secret is kept, so a leaked database can't be used to sign in.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_customer ON sessions(customer_id);

-- Links for creating an account or choosing a new password. Each works once.
CREATE TABLE email_links (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX email_links_created ON email_links(created_at);

-- NULL when someone bought without signing in.
ALTER TABLE orders ADD COLUMN customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL;
CREATE INDEX orders_customer ON orders(customer_id);
