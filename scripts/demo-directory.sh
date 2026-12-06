#!/usr/bin/env bash
# Copyright 2026 Carlos Fernández San Millán.
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# Starts a throwaway OpenLDAP directory with seven fictional people and their photos,
# for trying the add-on, reviewing it, and the end-to-end tests. Nothing is installed:
# the data lives in a temporary folder that is deleted when slapd stops (Ctrl+C).
#
#   scripts/demo-directory.sh [port]        default port 3389
#
# Then, in the add-on's settings:  server  ldap://127.0.0.1:3389
#                                  base DN dc=example,dc=org
#                                  bind DN empty (anonymous), or
#                                          cn=Demo Reader,ou=people,dc=example,dc=org
#                                          with the password demo-reader
# Needs slapd: built into macOS (/usr/libexec/slapd); on Debian or Ubuntu
# `sudo apt install slapd`, on Fedora `sudo dnf install openldap-servers`.
set -euo pipefail
PORT="${1:-3389}"
HERE="$(cd "$(dirname "$0")/.." && pwd)/examples/demo-directory"

SLAPD="$(command -v slapd || true)"
for candidate in /usr/libexec/slapd /usr/sbin/slapd; do
  [ -z "$SLAPD" ] && [ -x "$candidate" ] && SLAPD="$candidate"
done
[ -n "$SLAPD" ] || { echo "slapd not found; install OpenLDAP's server package." >&2; exit 1; }

SCHEMA=""
for dir in /etc/openldap/schema /etc/ldap/schema /usr/local/etc/openldap/schema /opt/homebrew/etc/openldap/schema; do
  [ -f "$dir/inetorgperson.schema" ] && SCHEMA="$dir" && break
done
[ -n "$SCHEMA" ] || { echo "OpenLDAP schema files (inetorgperson.schema) not found." >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/db"

cat > "$WORK/slapd.conf" <<CONF
include $SCHEMA/core.schema
include $SCHEMA/cosine.schema
include $SCHEMA/inetorgperson.schema
pidfile $WORK/slapd.pid
database ldif
directory $WORK/db
suffix "dc=example,dc=org"
access to attrs=userPassword by anonymous auth by * none
access to * by * read
CONF

if command -v slappasswd >/dev/null; then
  HASH="$(slappasswd -s demo-reader)"
else
  HASH="$("$SLAPD" -Tpasswd -s demo-reader)"
fi
sed -e "s#@PHOTOS@#$HERE/photos#g" -e "s#@READER_HASH@#$HASH#" "$HERE/people.ldif" > "$WORK/people.ldif"
"$SLAPD" -Ta -f "$WORK/slapd.conf" -l "$WORK/people.ldif" >/dev/null

echo "Demo directory on ldap://127.0.0.1:$PORT, base DN dc=example,dc=org. Ctrl+C stops it."
"$SLAPD" -f "$WORK/slapd.conf" -h "ldap://127.0.0.1:$PORT" -d 0
