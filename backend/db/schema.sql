-- AlCentavo database schema
-- Money is always NUMERIC (never float)

CREATE TABLE users (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name           VARCHAR(100) NOT NULL,
    email          VARCHAR(255) NOT NULL UNIQUE,
    password_hash  VARCHAR(255) NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE accounts (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id          BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name             VARCHAR(100) NOT NULL,
    type             VARCHAR(30) NOT NULL DEFAULT 'cash'
                     CHECK (type IN ('cash', 'bank', 'card', 'savings', 'other')),
    currency         CHAR(3) NOT NULL DEFAULT 'USD',
    initial_balance  NUMERIC(14,2) NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, name)
);

CREATE TABLE categories (
    id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name      VARCHAR(100) NOT NULL,
    type      VARCHAR(10) NOT NULL CHECK (type IN ('income', 'expense')),
    UNIQUE (user_id, name, type)
);

CREATE TABLE transactions (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id       BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    category_id      BIGINT REFERENCES categories(id) ON DELETE SET NULL,
    type             VARCHAR(10) NOT NULL CHECK (type IN ('income', 'expense')),
    amount           NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    description      VARCHAR(255),
    transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
    -- Links the two transactions of a transfer between accounts (used later)
    transfer_id      UUID,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE budgets (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category_id   BIGINT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    amount_limit  NUMERIC(14,2) NOT NULL CHECK (amount_limit > 0),
    month         SMALLINT NOT NULL CHECK (month BETWEEN 1 AND 12),
    year          SMALLINT NOT NULL CHECK (year BETWEEN 2000 AND 2100),
    UNIQUE (user_id, category_id, month, year)
);

-- Indexes for the most frequent queries
CREATE INDEX idx_accounts_user             ON accounts (user_id);
CREATE INDEX idx_categories_user           ON categories (user_id);
CREATE INDEX idx_transactions_account_date ON transactions (account_id, transaction_date DESC);
CREATE INDEX idx_transactions_category     ON transactions (category_id);
CREATE INDEX idx_transactions_date         ON transactions (transaction_date);
CREATE INDEX idx_budgets_user_period       ON budgets (user_id, year, month);