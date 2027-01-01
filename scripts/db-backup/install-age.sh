#!/usr/bin/env bash
# Put a pinned release of age on PATH for a GitHub Actions job: install-age.sh DIR
#
# ⚠️ NOT THE DISTRIBUTION'S PACKAGE. Ubuntu's age (1.2.1 on the 26.04 runner, 1 Jan 2027) cannot
# read the post-quantum keys that age-keygen has made by default since 1.4. Both jobs of
# .github/workflows/db-backup.yml install through this file, so the restore test runs the same
# binary the weekly job seals with.
#
# This binary sees every member's rows in plaintext, so its checksum is pinned here beside the
# version. To upgrade, change both together, taking the checksum from the release's asset digest
# (gh api repos/FiloSottile/age/releases/tags/<tag>) and comparing it with a download of your own.
# Both come from the same release: for a check that does not, verify the asset's .proof the way
# age's SIGSUM.md describes.
set -euo pipefail

VERSION=v1.4.0
SHA256=63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd

dir="${1:?install-age.sh DIR}"
mkdir -p "$dir"
archive="$dir/age.tar.gz"
curl -fsSL --retry 3 -o "$archive" \
  "https://github.com/FiloSottile/age/releases/download/$VERSION/age-$VERSION-linux-amd64.tar.gz"
echo "$SHA256  $archive" | sha256sum --check --strict -
tar -xzf "$archive" -C "$dir" age/age age/age-keygen
rm "$archive"

got="$("$dir/age/age" --version)"
[ "$got" = "$VERSION" ] || {
  echo "!!! expected age $VERSION, installed $got" >&2
  exit 1
}
echo "age $got, checksum verified"
echo "$dir/age" >>"${GITHUB_PATH:?GITHUB_PATH is not set}"
