#!/bin/sh
# Local PostgreSQL 16 from Homebrew (D-050). Settings come from .env.
#   sh scripts/db.sh up     install if needed, start, and create the user and database
#   sh scripts/db.sh down   stop (data is kept)
set -e
cd "$(dirname "$0")/.."
[ -f .env ] || cp .env.example .env
set -a; . ./.env; set +a

command -v brew >/dev/null || { echo "Homebrew is needed: https://brew.sh"; exit 1; }
FORMULA=postgresql@16
BIN="$(brew --prefix)/opt/$FORMULA/bin"
DATA="$(brew --prefix)/var/$FORMULA"
PORT="${POSTGRES_PORT:-5433}"

case "$1" in
  up)
    [ -x "$BIN/postgres" ] || brew install "$FORMULA"
    # Homebrew's install doesn't always create the data folder, so make it here
    if [ ! -f "$DATA/PG_VERSION" ]; then
      LC_ALL=en_US.UTF-8 "$BIN/initdb" --locale=en_US.UTF-8 -E UTF-8 -D "$DATA"
      sed -i '' "s/^#\{0,1\}port = [0-9]*/port = $PORT/" "$DATA/postgresql.conf"
    fi
    "$BIN/pg_isready" -q -h localhost -p "$PORT" || brew services start "$FORMULA"
    i=0; until "$BIN/pg_isready" -q -h localhost -p "$PORT"; do
      i=$((i + 1)); [ $i -lt 30 ] || { echo "PostgreSQL didn't start. See $(brew --prefix)/var/log/$FORMULA.log"; exit 1; }
      sleep 1
    done
    PSQL="$BIN/psql -h localhost -p $PORT -d postgres -tAq"
    [ "$($PSQL -c "SELECT 1 FROM pg_roles WHERE rolname = '$POSTGRES_USER'")" = 1 ] ||
      $PSQL -c "CREATE ROLE \"$POSTGRES_USER\" LOGIN PASSWORD '$POSTGRES_PASSWORD'"
    [ "$($PSQL -c "SELECT 1 FROM pg_database WHERE datname = '$POSTGRES_DB'")" = 1 ] ||
      $PSQL -c "CREATE DATABASE \"$POSTGRES_DB\" OWNER \"$POSTGRES_USER\""
    echo "PostgreSQL is running on localhost:$PORT (database $POSTGRES_DB)"
    ;;
  down)
    brew services stop "$FORMULA"
    ;;
  *)
    echo "Usage: sh scripts/db.sh up|down"; exit 1
    ;;
esac
