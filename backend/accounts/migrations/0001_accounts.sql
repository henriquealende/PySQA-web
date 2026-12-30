-- Accounts (#378). Applied once by accounts/migrate.py, inside a transaction: do not write BEGIN or COMMIT here.
-- A released migration is never edited: change the schema with a new file, 0002_<name>.sql.
-- Never add a column for audio, results, passwords or IP addresses.
-- The size limits here are the backstop of the ones of accounts/contract.py.

CREATE TABLE users (
    id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    display_name  text        NOT NULL DEFAULT '' CHECK (char_length(display_name) <= 120),
    language      text        NOT NULL DEFAULT 'pt' CHECK (language IN ('pt', 'en')),
    company       text        NOT NULL DEFAULT '' CHECK (char_length(company) <= 120),      -- optional ('' = not said)
    sector        text        NOT NULL DEFAULT '' CHECK (char_length(sector) <= 120),       -- optional
    intended_use  text        NOT NULL DEFAULT '' CHECK (char_length(intended_use) <= 500), -- optional
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Who the person is at a provider. The key is (provider, subject) and nothing else: an e-mail is kept only to show which
-- account is signed in, is not unique and must never be used to find or merge accounts.
CREATE TABLE identities (
    provider    text        NOT NULL CHECK (provider IN ('google', 'microsoft')),
    subject     text        NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 255),
    user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    email       text        CHECK (char_length(email) <= 320),
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_user_idx ON identities (user_id);

-- Signed-in browsers. Only the SHA-256 of the cookie's token is stored: the table does not let anyone sign in.
CREATE TABLE auth_sessions (
    token_hash  bytea       PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL CHECK (expires_at > created_at)
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);
CREATE INDEX auth_sessions_expiry_idx ON auth_sessions (expires_at);

-- Acceptance of the privacy policy: which version and when.
CREATE TABLE consents (
    user_id         uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    policy_version  text        NOT NULL CHECK (char_length(policy_version) BETWEEN 1 AND 32),
    accepted_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, policy_version)
);

-- Batch models, processing flows and preferences. The number of items per user is limited by the API (contract.MAX_ITEMS).
CREATE TABLE saved_items (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind        text        NOT NULL CHECK (kind IN ('batch_model', 'batch_flow', 'preferences')),
    name        text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    -- jsonb writes spaces after ':' and ',', so this is twice the API's limit on the compact JSON
    payload     jsonb       NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 524288),
    revision    integer     NOT NULL DEFAULT 1 CHECK (revision >= 1),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, kind, name)    -- also the index of "the items of this user"
);
