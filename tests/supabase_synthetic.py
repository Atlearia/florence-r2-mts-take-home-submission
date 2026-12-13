"""Opt-in checks on an installed synthetic Supabase project. No record content is selected.

Run explicitly with python -m pytest tests/supabase_synthetic.py -q --tb=short.
The filename keeps these network checks out of the offline test suite.
"""

import secrets

import psycopg
import pytest

from florence.db import ROLE, Store, settings, utc


@pytest.fixture(scope="module")
def store():
    database = Store(config=settings())
    try:
        with database.transaction(secrets.token_urlsafe(32)) as tx:
            assert tx.one("select current_user as login")["login"] == ROLE
            assert tx.one(
                """select not rolbypassrls and not rolsuper as restricted
                   from pg_roles where rolname=current_user"""
            )["restricted"]
            assert tx.one(
                """select row_security_active('revisions') and
                   row_security_active('permissions') and
                   row_security_active('sessions') as active"""
            )["active"]
            assert tx.one(
                """select not has_table_privilege('revisions', 'UPDATE')
                   and not has_table_privilege('revisions', 'DELETE') as immutable"""
            )["immutable"]
        yield database
    finally:
        database.close()


@pytest.mark.parametrize(
    ("actor", "child", "expected"),
    [
        ("lead", "orchard/01", {"n01", "n06", "n07"}),
        ("lead", "orchard/02", {"n02"}),
        ("visitor", "orchard/01", {"n01"}),
        ("harbor-staff", "harbor/01", {"n03"}),
        ("past-staff", "orchard/01", set()),
        ("lead", "harbor/01", set()),
        ("visitor", "orchard/02", set()),
    ],
)
def test_raw_policy_filter_and_pool_reset(store, actor, child, expected):
    with store.transaction(secrets.token_urlsafe(32)) as tx:
        # Ask without application WHERE clauses on child or category.
        assert tx.one("select count(*) as n from revisions")["n"] == 0
        tx.identity(actor, child)
        rows = tx.rows(
            "select id from revisions where id in ('n01','n02','n03','n06','n07')"
        )
        assert {r["id"] for r in rows} == expected


class _Rollback(Exception):
    """Force rollback even if a policy unexpectedly permits the operation."""


@pytest.mark.parametrize(
    ("actor", "selected", "target", "kind", "allowed"),
    [
        ("lead", "orchard/01", "orchard/01", "routine", True),
        ("visitor", "orchard/01", "orchard/01", "routine", False),
        ("visitor", "orchard/01", "orchard/01", "health", False),
        ("lead", "orchard/01", "orchard/02", "routine", False),
        ("lead", "harbor/01", "harbor/01", "routine", False),
    ],
)
def test_policy_writes_in_rolled_back_transaction(
    store, actor, selected, target, kind, allowed
):
    with (
        pytest.raises(_Rollback if allowed else psycopg.errors.InsufficientPrivilege),
        store.transaction(secrets.token_urlsafe(32)) as tx,
    ):
        tx.identity(actor, selected)
        moment = utc()
        tx.query(
            """insert into revisions(id,child,kind,author,occurred,recorded,body)
               values(?,?,?,?,?,?,?)""",
            (
                secrets.token_urlsafe(24),
                target,
                kind,
                actor,
                moment,
                moment,
                "Fictional test.",
            ),
        )
        raise _Rollback
