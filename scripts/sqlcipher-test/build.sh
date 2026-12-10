#!/bin/sh
# Builds the SQLCipher that expo-sqlite vendors (the exact source the app ships)
# as a host shared library, so tests can run backup and restore against real SQLCipher.
# Output: .sqlcipher-test/libsqlite3.so.0 and .sqlcipher-test/python (the interpreter to use).
# Needs: a C compiler, OpenSSL headers (libssl-dev), and a Python whose sqlite3 module
# links libsqlite3 dynamically (Debian/Ubuntu /usr/bin/python3 does).
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SRC="$ROOT/node_modules/expo-sqlite/vendor/sqlcipher"
OUT="$ROOT/.sqlcipher-test"
mkdir -p "$OUT"

if [ ! -f "$OUT/libsqlite3.so.0" ] || [ "$SRC/sqlite3.c" -nt "$OUT/libsqlite3.so.0" ]; then
  # expo-sqlite prefixes every symbol with "ex"; undo that so Python's sqlite3 module links to it.
  sed 's/\bexsqlite3_/sqlite3_/g; s/\bexsqlite3\b/sqlite3/g' "$SRC/sqlite3.c" > "$OUT/sqlite3.c"
  # Same codec flags as node_modules/expo-sqlite/android/build.gradle (OpenSSL provider, as on Android).
  cc -O1 -shared -fPIC -o "$OUT/libsqlite3.so.0" \
    -DSQLITE_HAS_CODEC=1 -DSQLITE_EXTRA_INIT=sqlcipher_extra_init \
    -DSQLITE_EXTRA_SHUTDOWN=sqlcipher_extra_shutdown -DSQLCIPHER_CRYPTO_OPENSSL \
    -DSQLITE_TEMP_STORE=2 -DSQLITE_THREADSAFE=1 \
    "$OUT/sqlite3.c" -lcrypto -lpthread -lm -ldl
  rm -f "$OUT/sqlite3.c"
fi

for candidate in /usr/bin/python3 /usr/bin/python3.13 /usr/bin/python3.12 python3; do
  if LD_LIBRARY_PATH="$OUT" "$candidate" -I -c \
    "import sqlite3,sys; v=sqlite3.connect(':memory:').execute('PRAGMA cipher_version').fetchone(); sys.exit(0 if v else 1)" \
    2>/dev/null; then
    command -v "$candidate" > "$OUT/python"
    echo "SQLCipher test library ready ($candidate)"
    exit 0
  fi
done
echo "No Python found whose sqlite3 module loads the SQLCipher build" >&2
exit 1
