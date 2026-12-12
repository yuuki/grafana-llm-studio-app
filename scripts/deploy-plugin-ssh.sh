#!/usr/bin/env bash
# Build the plugin locally (frontend bundle and one backend binary) and install
# it into a remote Grafana's plugin directory over SSH. The build is unsigned:
# the remote Grafana must allow-list the plugin ID, or sign dist/ first with
# `make sign` (docs/plugin-signing-and-publishing.md).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/remote-sudo.sh
source "${SCRIPT_DIR}/lib/remote-sudo.sh"

# Both come from src/plugin.json (id, executable) and never change.
PLUGIN_ID="yuuki-llmstudio-app"
EXECUTABLE="gpx_yuuki_llmstudio_app"
TARGET_OS="${TARGET_OS:-linux}"
TARGET_ARCH="${TARGET_ARCH:-amd64}"
DEPLOY_HOST="${DEPLOY_HOST:-}"
DEPLOY_USER="${DEPLOY_USER:-}"
DEPLOY_PORT="${DEPLOY_PORT:-}"
REMOTE_PLUGIN_DIR="${REMOTE_PLUGIN_DIR:-/var/lib/grafana/plugins/${PLUGIN_ID}}"
PLUGIN_OWNER="${PLUGIN_OWNER:-grafana:grafana}"
REMOTE_SUDO="${REMOTE_SUDO:-0}"
RESTART_GRAFANA="${RESTART_GRAFANA:-0}"
GRAFANA_SERVICE="${GRAFANA_SERVICE:-grafana-server}"
SKIP_BUILD="${SKIP_BUILD:-0}"

if [[ -z "${DEPLOY_HOST}" ]]; then
  echo "DEPLOY_HOST is required" >&2
  exit 1
fi

if [[ -n "${DEPLOY_PORT}" && ! "${DEPLOY_PORT}" =~ ^[0-9]+$ ]]; then
  echo "DEPLOY_PORT must be a number" >&2
  exit 1
fi

# The remote side uses a POSIX shell, tar and (optionally) systemctl, so only
# the Unix release targets apply.
case "${TARGET_OS}/${TARGET_ARCH}" in
  linux/amd64 | linux/arm64 | darwin/amd64 | darwin/arm64) ;;
  *)
    echo "TARGET_OS/TARGET_ARCH must be linux/amd64, linux/arm64, darwin/amd64 or darwin/arm64" >&2
    exit 1
    ;;
esac
BACKEND_BIN="${EXECUTABLE}_${TARGET_OS}_${TARGET_ARCH}"

ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

SSH_TARGET="${DEPLOY_HOST}"
if [[ -n "${DEPLOY_USER}" ]]; then
  SSH_TARGET="${DEPLOY_USER}@${DEPLOY_HOST}"
fi

# Used by lib/remote-sudo.sh.
# shellcheck disable=SC2034
SSH_PORT_ARGS=()
if [[ -n "${DEPLOY_PORT}" ]]; then
  # shellcheck disable=SC2034
  SSH_PORT_ARGS=(-p "${DEPLOY_PORT}")
fi

# Ask for the sudo password (if needed) before the build, not after it.
remote_sudo_init

# The same steps as `make build`, for the chosen backend target.
# SKIP_BUILD=1 deploys an existing dist/, for example one signed with `make sign`.
if [[ "${SKIP_BUILD}" != "1" ]]; then
  npm run build
  npm run verify:bundle
  node scripts/build-backend.mjs --targets "${TARGET_OS}/${TARGET_ARCH}"
fi
if [[ ! -f "dist/${BACKEND_BIN}" ]]; then
  echo "dist/${BACKEND_BIN} is missing: build the plugin or unset SKIP_BUILD" >&2
  exit 1
fi

REMOTE_PLUGIN_DIR_Q="$(quote_remote "${REMOTE_PLUGIN_DIR}")"
REMOTE_SCRIPT="$(remote_install_script "${REMOTE_PLUGIN_DIR}")"
REMOTE_SCRIPT+=$'\n'"run chown -R $(quote_remote "${PLUGIN_OWNER}") ${REMOTE_PLUGIN_DIR_Q}"
REMOTE_SCRIPT+=$'\n'"run chmod -R a+rX ${REMOTE_PLUGIN_DIR_Q}"
REMOTE_SCRIPT+=$'\n'"run chmod +x $(quote_remote "${REMOTE_PLUGIN_DIR}/${BACKEND_BIN}")"
# Restart in the same session, so the password is sent once per run.
if [[ "${RESTART_GRAFANA}" == "1" ]]; then
  REMOTE_SCRIPT+=$'\n'"run systemctl restart $(quote_remote "${GRAFANA_SERVICE}")"
fi

# On macOS (bsdtar), --no-mac-metadata keeps xattrs such as com.apple.provenance
# out of the archive, otherwise the remote tar warns "Ignoring unknown extended
# header keyword". GNU tar does not know the flag and writes no such headers.
TAR_ARGS=(-C dist)
if tar --version 2>/dev/null | grep -q bsdtar; then
  TAR_ARGS+=(--no-mac-metadata)
fi
COPYFILE_DISABLE=1 tar "${TAR_ARGS[@]}" -cf - . | ssh_remote "${REMOTE_SCRIPT}"

cat <<EOF
Deployed ${PLUGIN_ID} to ${SSH_TARGET}:${REMOTE_PLUGIN_DIR}

Next steps:
1. Unless dist/ was signed, allow the unsigned plugin in Grafana: GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS=${PLUGIN_ID}
2. Restart Grafana if you did not set RESTART_GRAFANA=1 (it reads plugin.json only at start)
3. Install and configure grafana-llm-app on the same Grafana (see README.md, Production Deployment)
EOF
