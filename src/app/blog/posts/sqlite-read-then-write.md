---
title: "SQLite won't wait if you read first"
date: "2026-12-30"
tags: ["sqlite", "databases", "concurrency", "python", "node"]
excerpt: "A transaction that reads and then writes can fail with \"database is locked\" in 0 ms, however long the busy timeout is. BEGIN IMMEDIATE makes it wait. Python's isolation_level setting looks like the same fix and loses updates instead."
---

Two connections share one SQLite database, and each will wait up to five seconds for a lock. Connection `a` reads a counter inside a transaction. Connection `b` adds one to it and commits. Then `a` tries to write:

```python
import sqlite3
import time

def connect():
    # isolation_level=None: Python sends only the BEGINs we write ourselves
    return sqlite3.connect("demo.db", timeout=5, isolation_level=None)

a, b = connect(), connect()
a.execute("pragma journal_mode=wal")
a.execute("drop table if exists counter")
a.execute("create table counter(n int)")
a.execute("insert into counter values (0)")

a.execute("begin")
n = a.execute("select n from counter").fetchone()[0]

b.execute("update counter set n = n + 1")

start = time.monotonic()
try:
    a.execute("update counter set n = ?", (n + 1,))
except sqlite3.OperationalError as e:
    waited = (time.monotonic() - start) * 1000
    print(f"{e.sqlite_errorname}: {e} after {waited:.0f} ms")
a.execute("rollback")
```

```
SQLITE_BUSY_SNAPSHOT: database is locked after 0 ms
```

`b` has already finished by the time `a` writes, and the five-second timeout is never used. Raising it to a minute changes nothing. The Python snippets in this post run in order, in one file. I ran everything here on Linux with Python 3.12.13 and SQLite 3.53.1, and repeated the lock failures in Node 26.12.1 with its built-in SQLite 3.54.0.

## Why there is nothing to wait for

A plain `BEGIN` takes no lock. It is short for `BEGIN DEFERRED`, and [the transaction starts at the first statement that touches the database](https://www.sqlite.org/lang_transaction.html). If that statement is a `SELECT`, you get a read transaction, which sees the database as it was at that moment. The first write then has to upgrade it to a write transaction.

In WAL mode, `b` can commit while `a` is still reading. After that, `a` holds an old version of the data. Letting it write would [fork the history of the database file](https://www.sqlite.org/isolation.html), so SQLite refuses. No amount of waiting makes the old version current again.

The upgrade also fails at once when `b` has written but not yet committed. That case returns plain `SQLITE_BUSY`, in WAL mode and in the older rollback-journal mode. The [busy handler documentation](https://www.sqlite.org/c3ref/busy_handler.html) explains it for the rollback journal: the reader waits for the writer to finish, the writer waits for the reader to let go, and neither can move. SQLite breaks the deadlock by returning the error without calling the busy handler, and the busy timeout is a busy handler.

You can see the rule in [`btree.c`](https://github.com/sqlite/sqlite/blob/version-3.53.1/src/btree.c#L3736-L3737). The loop that starts a transaction calls the busy handler only if no transaction was open already:

```c
}while( (rc&0xFF)==SQLITE_BUSY && pBt->inTransaction==TRANS_NONE &&
        btreeInvokeBusyHandler(pBt) );
```

## Say you will write before you read

`BEGIN IMMEDIATE` takes the write lock up front. At that point the connection has read nothing, so waiting is safe and the timeout applies:

```python
def increment(db):
    db.execute("begin immediate")
    try:
        n = db.execute("select n from counter").fetchone()[0]
        db.execute("update counter set n = ?", (n + 1,))
        db.execute("commit")
    except BaseException:
        if db.in_transaction:
            db.execute("rollback")
        raise

increment(a)
increment(b)
print(a.execute("select n from counter").fetchone()[0])  # 3
```

With another connection holding the write lock for 500 ms, `begin immediate` waited about 530 ms and succeeded, in both journal modes. It can still fail with `SQLITE_BUSY` if the lock is held for longer than the timeout.

In WAL mode, once `begin immediate` succeeds, [nothing later in that transaction fails with `SQLITE_BUSY`](https://www.sqlite.org/isolation.html). In rollback-journal mode, `COMMIT` still has to wait for open readers, and it [can return `SQLITE_BUSY`](https://www.sqlite.org/lang_transaction.html) if they outlast the timeout. The transaction stays open after that, so you can run `COMMIT` again.

A counter doesn't need any of this. `update counter set n = n + 1` reads and writes in one statement, and run on its own it waits its turn too. The explicit transaction is for when your code has to look at the value before it decides what to write.

Many libraries have a switch for it. In better-sqlite3 you call [`.immediate()`](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md#transactionfunction---function) on the transaction function. Django 5.1 added [`"transaction_mode": "IMMEDIATE"`](https://docs.djangoproject.com/en/5.2/ref/databases/#transactions-behavior).

## Python's setting covers only the write

Python's `sqlite3` module has a setting that looks like the same switch, `isolation_level="IMMEDIATE"`. By default the module opens transactions for you, but [only before `INSERT`, `UPDATE`, `DELETE` or `REPLACE`](https://docs.python.org/3/library/sqlite3.html#transaction-control-via-the-isolation-level-attribute). A `SELECT` before that runs outside the transaction:

```python
c = sqlite3.connect("demo.db", timeout=5, isolation_level="IMMEDIATE")
d = sqlite3.connect("demo.db", timeout=5, isolation_level="IMMEDIATE")

before = c.execute("select n from counter").fetchone()[0]
also_before = d.execute("select n from counter").fetchone()[0]

c.execute("update counter set n = ?", (before + 1,))
c.commit()
d.execute("update counter set n = ?", (also_before + 1,))
d.commit()

after = c.execute("select n from counter").fetchone()[0]
print(after - before)  # 1, after two increments
```

There is no error, and one increment is gone. The default `isolation_level` gives the same result. This is worse than "database is locked", which at least stops the stale write. To protect a read in Python, send `begin immediate` yourself before it, as `increment` does.

This works in the default mode and with `isolation_level=None`. It does not work with `autocommit=False`, which Python 3.12 added and [the docs now recommend](https://docs.python.org/3/library/sqlite3.html#sqlite3.Connection.autocommit). In that mode Python keeps a plain `BEGIN` open for you. A read followed by a write can fail as in the first example, and your own `begin immediate` raises "cannot start a transaction within a transaction".

## Retry the whole transaction

If you can't change how the transaction starts, catching the error and running the `UPDATE` again is not enough. In WAL mode, I had `b` hold the lock while `a` tried to upgrade, then let `b` commit, and ran the same `UPDATE` twice more in `a`'s transaction:

```
first try, b still writing    SQLITE_BUSY
again, b has committed        SQLITE_BUSY_SNAPSHOT
again                         SQLITE_BUSY_SNAPSHOT
after rollback, new BEGIN     ok
```

Roll back, start again, and repeat the read, because the value you read is what went stale.

The two codes share the message "database is locked", so log the code as well. In Python 3.11 and later it is `e.sqlite_errorname`. In Node's `node:sqlite` it is `err.errcode`, 5 for `SQLITE_BUSY` and 517 for `SQLITE_BUSY_SNAPSHOT`. A 517 means the transaction had already read when it tried to write.

## Keep plain BEGIN for reads

`BEGIN IMMEDIATE` on every transaction gives up a good part of WAL mode, where readers and a writer can work at the same time. SQLite allows one write transaction at a time, and an immediate transaction counts as one even if it never writes.

I ran eight processes, each doing ten read-only transactions held open for 10 ms. With `BEGIN` they overlapped and finished in 0.10 s. With `BEGIN IMMEDIATE` they queued and took 1.2 to 1.3 s over three runs. Use it for transactions that will write, and do slow work such as network calls before you open one, because every other writer waits until you commit.
