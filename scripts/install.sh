#!/usr/bin/env sh
set -eu

INSTALL_DIR="${YUCK_INSTALL_DIR:-$HOME/.local/bin}"
INSTALL_NAME="${YUCK_INSTALL_NAME:-yuck}"
VERSION="${YUCK_VERSION:-latest}"
BASE_URL="${YUCK_INSTALL_BASE:-https://github.com/yuck-sh/yuck/releases/${VERSION}/download}"
ARTIFACT_URL="${YUCK_ARTIFACT_URL:-$BASE_URL/yuck.mjs}"
TMP_FILE="${TMPDIR:-/tmp}/yuck-install-$$"

if ! command -v node >/dev/null 2>&1; then
  echo "yuck install failed: node >= 22 required" >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "yuck install failed: node >= 22 required, found $(node -v)" >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR"

if command -v curl >/dev/null 2>&1; then
  curl -fsSL "$ARTIFACT_URL" -o "$TMP_FILE"
elif command -v wget >/dev/null 2>&1; then
  wget -qO "$TMP_FILE" "$ARTIFACT_URL"
else
  echo "yuck install failed: curl or wget required" >&2
  exit 1
fi

chmod 755 "$TMP_FILE"
mv "$TMP_FILE" "$INSTALL_DIR/$INSTALL_NAME"

echo "Installed yuck to $INSTALL_DIR/$INSTALL_NAME"
case ":$PATH:" in
  *":$INSTALL_DIR:"*) ;;
  *) echo "Add $INSTALL_DIR to PATH to run yuck from any shell." ;;
esac
