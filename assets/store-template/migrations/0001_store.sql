-- Money is always whole kobo: 500000 is ₦5,000.
CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  specs TEXT NOT NULL DEFAULT '',            -- one "Label: value" per line
  delivery TEXT NOT NULL DEFAULT 'standard'
    CHECK (delivery IN ('standard', 'bulky', 'pickup', 'ask')),
  active INTEGER NOT NULL DEFAULT 1
);

-- Every product has at least one option. A product without sizes or colours has one with no label.
CREATE TABLE variants (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  label TEXT NOT NULL DEFAULT '',
  price_kobo INTEGER NOT NULL CHECK (price_kobo > 0),
  stock INTEGER CHECK (stock IS NULL OR stock >= 0),  -- NULL means made to order, never sells out
  active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX variants_product ON variants(product_id);

-- shortcut: photos live in the database, about 150 KB each. Move to R2 past roughly 1,000 photos.
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  type TEXT NOT NULL,
  data BLOB NOT NULL,
  added_at INTEGER NOT NULL
);
CREATE INDEX photos_product ON photos(product_id, added_at);

CREATE TABLE zones (
  id INTEGER PRIMARY KEY,
  state TEXT NOT NULL,
  name TEXT NOT NULL,
  fee_kobo INTEGER NOT NULL CHECK (fee_kobo >= 0),
  bulky_fee_kobo INTEGER CHECK (bulky_fee_kobo >= 0), -- NULL means bulky items need a quote here
  time TEXT NOT NULL,
  pickup INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,      -- in the customer's private order link
  pay_ref TEXT NOT NULL UNIQUE,    -- sent to Paystack
  pay_url TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN (
    'awaiting_payment', 'paid', 'preparing', 'out_for_delivery', 'ready_for_pickup', 'completed',
    'paid_needs_attention', 'cancelled', 'refund_pending', 'refunded')),
  issue TEXT NOT NULL DEFAULT '',  -- why the owner needs to look at it
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  phone2 TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  area TEXT NOT NULL,
  pickup INTEGER NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  landmark TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  items_kobo INTEGER NOT NULL,
  fee_kobo INTEGER NOT NULL,
  total_kobo INTEGER NOT NULL CHECK (total_kobo > 0),
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  paid_kobo INTEGER,
  stock_taken INTEGER NOT NULL DEFAULT 0,  -- 0 no, 1 yes, 2 only while being taken
  refund_try INTEGER NOT NULL DEFAULT 0,
  email_error TEXT NOT NULL DEFAULT ''
);
CREATE INDEX orders_status ON orders(status, id);

-- Names and prices are copied, so later product changes never alter an old order.
CREATE TABLE order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  variant_id INTEGER NOT NULL REFERENCES variants(id),
  name TEXT NOT NULL,
  label TEXT NOT NULL,
  price_kobo INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (order_id, variant_id)
);
