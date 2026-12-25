"""Every test process gets an empty database: SQLite, or PostgreSQL on the server in ODYSSEY_TEST_POSTGRES."""

import os
import tempfile
import uuid

import pytest
from sqlalchemy import create_engine, text


def new_database() -> str:
    server = os.environ.get("ODYSSEY_TEST_POSTGRES")
    if not server:
        return f"sqlite:///{tempfile.mkdtemp()}/test.db"
    name = f"odyssey_test_{uuid.uuid4().hex}"
    url = f"{server.replace('postgresql://', 'postgresql+psycopg://')}/postgres"
    with create_engine(url, isolation_level="AUTOCOMMIT").connect() as con:
        con.execute(text(f"CREATE DATABASE {name}"))
    return f"{server}/{name}"


# The API reads the address when it is imported, so it has to be set before the tests are loaded.
os.environ["DATABASE_URL"] = new_database()


@pytest.fixture
def fresh_database() -> str:
    return new_database()
