#!/bin/bash
# CI only: loads the signing certificate into a keychain that disappears with the runner.
set -euo pipefail
if [ -z "${MAC_CERTIFICATE:-}" ]; then
  echo "No signing certificate: this build is ad hoc and must not be released."
  exit 0
fi
keychain="$RUNNER_TEMP/signing.keychain-db"
certificate="$RUNNER_TEMP/signing.p12"
password="$(openssl rand -hex 24)"
trap 'rm -f -- "$certificate"' EXIT
printf '%s' "$MAC_CERTIFICATE" | base64 -D > "$certificate"
security create-keychain -p "$password" "$keychain"
security set-keychain-settings "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$certificate" -k "$keychain" -P "$MAC_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple: -s -k "$password" "$keychain" > /dev/null
security list-keychains -d user -s "$keychain" login.keychain-db
identity="$(security find-identity -p codesigning "$keychain" | awk '/"/ { print $2; exit }')"
expected="$(tr -d '[:space:]' < scripts/signing-certificate.sha1)"
if [ "$identity" != "$expected" ]; then
  echo "Wrong certificate: installed launchers would refuse this update." >&2
  exit 1
fi
{ echo "SIGNING_IDENTITY=$identity"; echo "SIGNING_KEYCHAIN=$keychain"; } >> "$GITHUB_ENV"
