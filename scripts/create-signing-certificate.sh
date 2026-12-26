#!/bin/bash
# Run once, from the repository, by its owner: creates the macOS signing certificate and stores it in the GitHub secrets.
# Keep the backup folder safe. A new certificate forces every Mac user to reinstall by hand.
set -euo pipefail
backup="${1:-$HOME/fbd-launcher-signature}"
repository=Fixed-By-Design/launcher
fingerprint=scripts/signing-certificate.sha1
if [ -e "$backup" ] || [ -e "$fingerprint" ]; then
  echo "A certificate already exists ($backup or $fingerprint). Nothing was changed." >&2
  exit 1
fi
gh secret list -R "$repository" > /dev/null
umask 077
mkdir -p "$backup"
cat > "$backup/certificate.cnf" <<'CONFIG'
[req]
distinguished_name = name
x509_extensions = usage
prompt = no
[name]
CN = Fixed By Design Launcher
[usage]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
CONFIG
openssl=/usr/bin/openssl
"$openssl" rand -hex 24 | tr -d '\n' > "$backup/password.txt"
"$openssl" req -x509 -newkey rsa:3072 -nodes -days 7300 -config "$backup/certificate.cnf" -keyout "$backup/key.pem" -out "$backup/certificate.pem" 2> /dev/null
"$openssl" pkcs12 -export -inkey "$backup/key.pem" -in "$backup/certificate.pem" -out "$backup/certificate.p12" -passout "file:$backup/password.txt"
rm "$backup/key.pem" "$backup/certificate.cnf"
base64 -i "$backup/certificate.p12" | tr -d '\n' | gh secret set MAC_CERTIFICATE -R "$repository"
gh secret set MAC_CERTIFICATE_PASSWORD -R "$repository" < "$backup/password.txt"
"$openssl" x509 -in "$backup/certificate.pem" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g' > "$fingerprint"
echo "Certificate stored in the GitHub secrets. Commit $fingerprint and back up $backup."
