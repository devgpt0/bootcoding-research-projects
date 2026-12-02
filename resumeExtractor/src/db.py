"""Candidate database storage for resume_parser (SQLite by default, or PostgreSQL via .env / --db-url)."""
import os
import re
import sqlite3
from urllib.parse import quote_plus

TABLE_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _strip_nul(value):
    """Remove NUL characters recursively before values reach PostgreSQL text fields."""
    if isinstance(value, str):
        return value.replace("\x00", "")
    if isinstance(value, list):
        return [_strip_nul(item) for item in value]
    if isinstance(value, tuple):
        return tuple(_strip_nul(item) for item in value)
    if isinstance(value, dict):
        return {_strip_nul(key): _strip_nul(item) for key, item in value.items()}
    return value


def validate_table_name(table_name):
    name = (table_name or "candidates").strip()
    if not TABLE_NAME_RE.fullmatch(name):
        raise ValueError(f"Invalid table name '{name}'. Use letters, digits, and underscores only.")
    return name


def _normalize_pg_url(url):
    if url.startswith("postgres://"):
        return "postgresql+psycopg2://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg2://" + url[len("postgresql://"):]
    return url


def resolve_database_url(db_url=None):
    """Return a PostgreSQL/SQLAlchemy URL if configured via --db-url or .env, else None (use SQLite)."""
    explicit = (db_url or os.environ.get("DATABASE_URL") or "").strip()
    if explicit:
        return _normalize_pg_url(explicit)

    host = (os.environ.get("PGHOST") or os.environ.get("DB_HOST") or "").strip()
    dbname = (os.environ.get("PGDATABASE") or os.environ.get("DB_NAME") or "").strip()
    user = (os.environ.get("PGUSER") or os.environ.get("DB_USER") or "").strip()
    password = os.environ.get("PGPASSWORD") or os.environ.get("DB_PASSWORD") or ""
    port = (os.environ.get("PGPORT") or os.environ.get("DB_PORT") or "5432").strip()
    sslmode = (os.environ.get("PGSSLMODE") or os.environ.get("DB_SSLMODE") or "").strip()

    if not any([host, dbname, user]):
        return None

    host = host or "localhost"
    dbname = dbname or "postgres"
    user = user or "postgres"
    auth = f"{quote_plus(user)}:{quote_plus(password)}@" if password else f"{quote_plus(user)}@"
    query = f"?sslmode={quote_plus(sslmode)}" if sslmode else ""
    return f"postgresql+psycopg2://{auth}{host}:{port}/{quote_plus(dbname)}{query}"


def _dedupe_sqlite_emails(db, table, columns):
    db.execute(
        f'DELETE FROM "{table}" WHERE rowid IN ('
        'SELECT rowid FROM (SELECT rowid, ROW_NUMBER() OVER '
        '(PARTITION BY lower(trim("email")) ORDER BY "updated_at" DESC, "file" ASC) AS rn '
        f'FROM "{table}" WHERE trim(coalesce("email", \'\')) <> \'\') '
        'WHERE rn > 1)'
    )


def ensure_sqlite_database(db, columns, table_name="candidates"):
    """Create/update the SQLite table and migrate away obsolete edu1/edu2/edu3 columns."""
    table = validate_table_name(table_name)
    definitions = [f'"{column}" ' + ("REAL" if column == "experience_years" else "TEXT")
                   for column in columns if column != "file"]

    def create_table(target_table):
        db.execute(
            f'CREATE TABLE "{target_table}" ('
            '"file" TEXT PRIMARY KEY, ' + ", ".join(definitions) +
            ', "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)'
        )

    exists = db.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
        (table,),
    ).fetchone()
    if not exists:
        create_table(table)
    else:
        existing = {row[1] for row in db.execute(f'PRAGMA table_info("{table}")')}
        legacy = {column for column in existing
                  if re.fullmatch(r"edu[1-3]_(?:degree|college|start|end|grade)", column)
                  or re.fullmatch(r"secondary_(?:qualification|institution|score|year)", column)}
        obsolete_output_columns = existing & {"languages", "error", "llm_error"}
        if legacy or obsolete_output_columns:
            temp_table = f"{table}__education_migration"
            db.execute(f'DROP TABLE IF EXISTS "{temp_table}"')
            create_table(temp_table)
            keep = [column for column in [*columns, "updated_at"] if column in existing]
            if keep:
                quoted = ", ".join(f'"{column}"' for column in keep)
                db.execute(f'INSERT INTO "{temp_table}" ({quoted}) SELECT {quoted} FROM "{table}"')
            db.execute(f'DROP TABLE "{table}"')
            db.execute(f'ALTER TABLE "{temp_table}" RENAME TO "{table}"')
            existing = {row[1] for row in db.execute(f'PRAGMA table_info("{table}")')}

        for column in columns:
            if column not in existing:
                kind = "REAL" if column == "experience_years" else "TEXT"
                db.execute(f'ALTER TABLE "{table}" ADD COLUMN "{column}" {kind}')
    _dedupe_sqlite_emails(db, table, columns)
    db.execute(f'CREATE UNIQUE INDEX IF NOT EXISTS "{table}_email_uq" '
               f'ON "{table}" (lower(trim("email"))) '
               f"WHERE \"email\" IS NOT NULL AND trim(\"email\") <> ''")
    db.execute(f'CREATE UNIQUE INDEX IF NOT EXISTS "{table}_content_hash_uq" '
               f'ON "{table}" ("content_hash") WHERE "content_hash" IS NOT NULL AND "content_hash" <> \'\'')


def save_sqlite_candidate(db, columns, row, table_name="candidates"):
    row = _strip_nul(row)
    table = validate_table_name(table_name)
    content_hash = row.get("content_hash")
    if content_hash:
        duplicate = db.execute(
            f'SELECT "file" FROM "{table}" WHERE "content_hash" = ? AND "file" <> ? LIMIT 1',
            (content_hash, row.get("file", "")),
        ).fetchone()
        if duplicate:
            return False
    email = str(row.get("email") or "").strip().casefold()
    if email:
        existing = db.execute(
            f'SELECT "file" FROM "{table}" WHERE lower(trim("email")) = ? AND "file" <> ? LIMIT 1',
            (email, row.get("file", "")),
        ).fetchone()
        if existing:
            return False
    names = ", ".join(f'"{column}"' for column in columns)
    placeholders = ", ".join("?" for _ in columns)
    updates = ", ".join(
        f'"{column}" = excluded."{column}"' for column in columns if column != "file"
    )
    db.execute(
        f'INSERT INTO "{table}" ({names}) VALUES ({placeholders}) '
        f'ON CONFLICT("file") DO UPDATE SET {updates}, "updated_at" = CURRENT_TIMESTAMP',
        [row.get(column, "") for column in columns],
    )
    return True


class SQLiteCandidateStore:
    def __init__(self, db_path, columns, table_name="candidates"):
        self.db_path = db_path
        self.columns = columns
        self.table_name = validate_table_name(table_name)
        self.conn = None

    def __enter__(self):
        self.conn = sqlite3.connect(self.db_path)
        ensure_sqlite_database(self.conn, self.columns, self.table_name)
        return self

    def save(self, row):
        return save_sqlite_candidate(self.conn, self.columns, row, self.table_name)

    def commit(self):
        self.conn.commit()

    def existing_files(self):
        return {r[0] for r in self.conn.execute(f'SELECT "file" FROM "{self.table_name}"')}

    def __exit__(self, exc_type, exc, tb):
        if self.conn is not None:
            try:
                if exc_type is None:
                    self.conn.commit()
                else:
                    self.conn.rollback()
            finally:
                self.conn.close()
                self.conn = None


class SQLAlchemyCandidateStore:
    """PostgreSQL / SQLAlchemy-backed candidate store (visible directly in DBeaver)."""

    def __init__(self, db_url, columns, table_name="candidates"):
        self.db_url = db_url
        self.columns = columns
        self.table_name = validate_table_name(table_name)
        self.engine = None
        self.conn = None

    def __enter__(self):
        from sqlalchemy import create_engine, text

        self.engine = create_engine(self.db_url, pool_pre_ping=True)
        self.conn = self.engine.connect()
        self._ensure_table(text)
        return self

    def _ensure_table(self, text):
        table = self.table_name
        definitions = [
            f'"{column}" ' + ("DOUBLE PRECISION" if column == "experience_years" else "TEXT")
            for column in self.columns if column != "file"
        ]
        self.conn.execute(text(
            f'CREATE TABLE IF NOT EXISTS "{table}" ('
            '"file" TEXT PRIMARY KEY, ' + ", ".join(definitions) +
            ', "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)'
        ))
        for column in self.columns:
            if column == "file":
                continue
            kind = "DOUBLE PRECISION" if column == "experience_years" else "TEXT"
            self.conn.execute(text(
                f'ALTER TABLE "{table}" ADD COLUMN IF NOT EXISTS "{column}" {kind}'
            ))
        for obsolete in ("languages", "error", "llm_error"):
            self.conn.execute(text(f'ALTER TABLE "{table}" DROP COLUMN IF EXISTS "{obsolete}"'))
        self.conn.execute(text(
            f'CREATE UNIQUE INDEX IF NOT EXISTS "{table}_content_hash_uq" '
            f'ON "{table}" ("content_hash") WHERE "content_hash" IS NOT NULL AND "content_hash" <> \'\''
        ))
        self.conn.execute(text(
            f'DELETE FROM "{table}" AS candidate USING ('
            f'SELECT "file", ROW_NUMBER() OVER (PARTITION BY lower(btrim("email")) '
            f'ORDER BY "updated_at" DESC, "file" ASC) AS rn FROM "{table}" '
            'WHERE "email" IS NOT NULL AND btrim("email") <> \'\') AS duplicate '
            'WHERE candidate."file" = duplicate."file" AND duplicate.rn > 1'
        ))
        self.conn.execute(text(
            f'CREATE UNIQUE INDEX IF NOT EXISTS "{table[:40]}_email_uq" '
            f'ON "{table}" (lower(btrim("email"))) '
            'WHERE "email" IS NOT NULL AND btrim("email") <> \'\''
        ))
        self.conn.commit()

    def save(self, row):
        from sqlalchemy import text

        row = _strip_nul(row)
        table = self.table_name
        content_hash = row.get("content_hash")
        existing_key = self.conn.execute(
            text(f'SELECT "file" FROM "{table}" WHERE "content_hash" = :hash AND "file" <> :file LIMIT 1'),
            {"hash": content_hash or "", "file": row.get("file", "")},
        ).first() if content_hash else None
        if existing_key:
            return False
        email = str(row.get("email") or "").strip()
        if email:
            existing_email = self.conn.execute(
                text(f'SELECT 1 FROM "{table}" WHERE lower(btrim("email")) = lower(btrim(:email)) '
                     'AND "file" <> :file LIMIT 1'),
                {"email": email, "file": row.get("file", "")},
            ).first()
            if existing_email:
                return False
        names = ", ".join(f'"{column}"' for column in self.columns)
        params = {f"p_{i}": self._coerce_value(column, row.get(column, "")) for i, column in enumerate(self.columns)}
        placeholders = ", ".join(f":p_{i}" for i in range(len(self.columns)))
        updates = ", ".join(
            f'"{column}" = EXCLUDED."{column}"' for column in self.columns if column != "file"
        )
        update_stmt = text(
            f'UPDATE "{table}" SET ' + ", ".join(
                f'"{column}" = :p_{i}' for i, column in enumerate(self.columns) if column != "file"
            ) + ', "updated_at" = CURRENT_TIMESTAMP WHERE "file" = :p_0'
        )
        existing_file = self.conn.execute(
            text(f'SELECT 1 FROM "{table}" WHERE "file" = :file'), {"file": row.get("file", "")}
        ).first()
        if existing_file:
            self.conn.execute(update_stmt, params)
            saved = True
        else:
            result = self.conn.execute(
                text(f'INSERT INTO "{table}" ({names}) VALUES ({placeholders}) ON CONFLICT DO NOTHING'),
                params,
            )
            saved = result.rowcount > 0
        self.conn.commit()
        return saved

    def commit(self):
        """Commit a batch chunk on PostgreSQL when the runner requests it."""
        if self.conn is not None:
            self.conn.commit()

    def existing_files(self):
        from sqlalchemy import text

        return {r[0] for r in self.conn.execute(text(f'SELECT "file" FROM "{self.table_name}"'))}

    @staticmethod
    def _coerce_value(column, value):
        value = _strip_nul(value)
        if column == "experience_years":
            if value is None or (isinstance(value, str) and not value.strip()):
                return None
            return float(value)
        if value is None:
            return ""
        return str(value)

    def __exit__(self, exc_type, exc, tb):
        try:
            if self.conn is not None:
                if exc_type is None:
                    self.conn.commit()
                else:
                    self.conn.rollback()
                self.conn.close()
                self.conn = None
        finally:
            if self.engine is not None:
                self.engine.dispose()
                self.engine = None


def open_candidate_store(columns, db_path, db_url=None, table_name=None):
    table = validate_table_name(table_name or os.environ.get("DB_TABLE") or "candidates")
    resolved_url = resolve_database_url(db_url)
    if resolved_url:
        if resolved_url.startswith("sqlite:///"):
            sqlite_path = resolved_url[len("sqlite:///"):]
            return SQLiteCandidateStore(sqlite_path, columns, table), f"{sqlite_path} ({table})"
        return SQLAlchemyCandidateStore(resolved_url, columns, table), f"{_redact_url_password(resolved_url)} ({table})"
    return SQLiteCandidateStore(db_path, columns, table), f"{db_path} ({table})"


def _redact_url_password(url):
    return re.sub(r":([^:@/]+)@", ":****@", url, count=1)
