
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    code TEXT NOT NULL UNIQUE,

    amount INTEGER NOT NULL,

    donor_name TEXT NOT NULL,

    message TEXT DEFAULT '',

    anonymous INTEGER DEFAULT 0,

    status TEXT DEFAULT 'pending',

    transaction_id INTEGER UNIQUE,

    created_at TEXT DEFAULT CURRENT_TIMESTAMP,

    paid_at TEXT
);


CREATE TABLE IF NOT EXISTS bank_transactions (
    transaction_id INTEGER PRIMARY KEY,

    payload TEXT NOT NULL,

    received_at TEXT DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE IF NOT EXISTS donations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    order_code TEXT NOT NULL UNIQUE,

    donor_name TEXT NOT NULL,

    amount INTEGER NOT NULL,

    message TEXT DEFAULT '',

    paid_at TEXT NOT NULL
);


CREATE INDEX IF NOT EXISTS idx_orders_code
ON orders(code);


CREATE INDEX IF NOT EXISTS idx_donations_paid_at
ON donations(paid_at);


CREATE INDEX IF NOT EXISTS idx_donations_name
ON donations(donor_name);
