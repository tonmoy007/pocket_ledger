"""One SQLCipher connection driven over stdin/stdout, one JSON request per line.

Used only by tests/helpers/sqlcipher-executor.ts. Each request is
{"id": n, "op": "exec"|"run"|"all"|"close", "sql": "...", "params": [...]}.
Each response is {"id": n, "ok": true, ...} or {"id": n, "ok": false, "error": "..."}.
"""
import json
import sqlite3
import sys

conn = sqlite3.connect(sys.argv[1], autocommit=True, check_same_thread=False)
conn.row_factory = sqlite3.Row


def handle(req):
    op = req["op"]
    if op == "exec":
        conn.executescript(req["sql"])
        return {}
    if op == "run":
        cur = conn.execute(req["sql"], req.get("params", []))
        cur.fetchall()
        return {"changes": max(cur.rowcount, 0)}
    if op == "all":
        cur = conn.execute(req["sql"], req.get("params", []))
        rows = [dict(r) for r in cur.fetchall()]
        for row in rows:
            for key, value in row.items():
                if isinstance(value, bytes):
                    row[key] = {"$hex": value.hex()}
        return {"rows": rows}
    if op == "close":
        conn.close()
        return {}
    raise ValueError("unknown op " + op)


for line in sys.stdin:
    req = json.loads(line)
    try:
        res = handle(req)
        res.update({"id": req["id"], "ok": True})
    except Exception as exc:  # reported back to the test, which decides
        res = {"id": req["id"], "ok": False, "error": str(exc)}
    sys.stdout.write(json.dumps(res) + "\n")
    sys.stdout.flush()
    if req["op"] == "close":
        break
