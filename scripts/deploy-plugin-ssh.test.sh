#!/usr/bin/env bash
# Tests for deploy-plugin-ssh.sh. A fake ssh runs the remote script locally,
# with fakes of sudo, systemctl and chown, so the tests check that the files
# land in place, not just the generated commands.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_DIR="$(mktemp -d)"
trap 'rm -rf "${TEST_DIR}"' EXIT

# Run the script from a copy, so the fake builds do not touch the real dist/.
WORK_DIR="${TEST_DIR}/repo"
mkdir -p "${WORK_DIR}"
cp -R "${ROOT_DIR}/scripts" "${WORK_DIR}/scripts"

FAKE_BIN="${TEST_DIR}/bin"
mkdir -p "${FAKE_BIN}"

cat > "${FAKE_BIN}/npm" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
printf 'npm %s\n' "$*" >> "${DEPLOY_TEST_LOG}"
mkdir -p dist
touch dist/module.js
EOF

# Stands in for `node scripts/build-backend.mjs --targets os/arch`.
cat > "${FAKE_BIN}/node" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
printf 'node %s\n' "$*" >> "${DEPLOY_TEST_LOG}"
[[ "$1" == scripts/build-backend.mjs && "$2" == --targets ]]
mkdir -p dist
printf 'binary' > "dist/gpx_yuuki_llmstudio_app_${3/\//_}"
EOF

# Answers the passwordless-sudo probe from DEPLOY_TEST_NOPASSWD and runs any
# other `bash -c '<script>'` command locally.
cat > "${FAKE_BIN}/ssh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
printf 'ssh %s\n' "${*:1:$#-1}" >> "${DEPLOY_TEST_LOG}"
remote="${*: -1}"
if [[ "${remote}" == 'sudo -n true' ]]; then
  echo "probe" >> "${DEPLOY_TEST_LOG}"
  [[ "${DEPLOY_TEST_NOPASSWD}" == "1" ]]
  exit
fi
echo "session" >> "${DEPLOY_TEST_LOG}"
eval "set -- ${remote#bash -c }"
bash -c "$1"
EOF

# Fake sudo: -n succeeds only on NOPASSWD hosts; -S checks the password line.
cat > "${FAKE_BIN}/sudo" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
mode="$1"
case "$1" in
  -n)
    shift
    [[ "${DEPLOY_TEST_NOPASSWD}" == "1" ]] || { echo "sudo: a password is required" >&2; exit 1; }
    ;;
  -S)
    shift 3 # -S -p ""
    IFS= read -r password
    [[ "${password}" == "${DEPLOY_TEST_PASSWORD}" ]] || { echo "sudo: incorrect password" >&2; exit 1; }
    ;;
  *)
    if [[ ! -t 0 ]]; then
      echo "sudo: a terminal is required to read the password" >&2
      exit 1
    fi
    ;;
esac
printf "privileged %s %s\n" "${mode}" "$*" >> "${DEPLOY_TEST_LOG}"
exec "$@"
EOF

for cmd in systemctl chown; do
  printf '%s\n' '#!/usr/bin/env bash' "printf '${cmd} %s\\n' \"\$*\" >> \"\${DEPLOY_TEST_LOG}\"" > "${FAKE_BIN}/${cmd}"
done
chmod +x "${FAKE_BIN}"/*

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

# run_deploy <case dir> <1 if sudo needs no password> [VAR=value...]
run_deploy() {
  local case_dir="${1}" nopasswd="${2}"
  shift 2
  mkdir -p "${case_dir}"
  (
    cd "${WORK_DIR}"
    env PATH="${FAKE_BIN}:${PATH}" \
      DEPLOY_TEST_LOG="${case_dir}/log" \
      DEPLOY_TEST_NOPASSWD="${nopasswd}" \
      DEPLOY_TEST_PASSWORD="p'w \$x" \
      DEPLOY_HOST="grafana.example.test" \
      DEPLOY_USER="deployer" \
      DEPLOY_PORT="2222" \
      REMOTE_PLUGIN_DIR="${case_dir}/plugins dir/yuuki-llmstudio-app" \
      REMOTE_SUDO="1" \
      RESTART_GRAFANA="1" \
      "$@" \
      bash scripts/deploy-plugin-ssh.sh </dev/null >/dev/null
  )
}

# assert_plugin_installed <case dir> [backend binary name]
assert_plugin_installed() {
  local case_dir="${1}" bin="${2:-gpx_yuuki_llmstudio_app_linux_amd64}"
  local dest="${case_dir}/plugins dir/yuuki-llmstudio-app"
  [[ -f "${dest}/module.js" ]] || fail "${case_dir}: module.js not installed"
  [[ -x "${dest}/${bin}" ]] || fail "${case_dir}: ${bin} not executable"
  grep -Fq 'npm run build' "${case_dir}/log" || fail "${case_dir}: no frontend build"
  grep -Fq 'npm run verify:bundle' "${case_dir}/log" || fail "${case_dir}: no bundle check"
  grep -Fq 'ssh -p 2222 deployer@grafana.example.test' "${case_dir}/log" || fail "${case_dir}: wrong ssh target"
  grep -Fq "chown -R grafana:grafana ${dest}" "${case_dir}/log" || fail "${case_dir}: no chown"
  grep -Fq 'systemctl restart grafana-server' "${case_dir}/log" || fail "${case_dir}: no restart"
}

# Passwordless sudo.
case_dir="${TEST_DIR}/nopasswd"
run_deploy "${case_dir}" 1 || fail "NOPASSWD deploy failed"
assert_plugin_installed "${case_dir}"
grep -Fq 'node scripts/build-backend.mjs --targets linux/amd64' "${case_dir}/log" || fail "no linux/amd64 backend build"
grep -Fq 'privileged -n systemctl restart grafana-server' "${case_dir}/log" || fail "restart not via sudo -n"

# sudo needs a password: it travels ahead of the archive on stdin.
case_dir="${TEST_DIR}/password"
run_deploy "${case_dir}" 0 DEPLOY_SUDO_PASSWORD="p'w \$x" || fail "password deploy failed"
assert_plugin_installed "${case_dir}"
grep -Fq 'privileged -S systemctl restart grafana-server' "${case_dir}/log" || fail "restart not via sudo -S"

# A wrong password stops the deploy before anything is installed.
case_dir="${TEST_DIR}/wrong-password"
if run_deploy "${case_dir}" 0 DEPLOY_SUDO_PASSWORD="wrong" 2>/dev/null; then
  fail "deploy succeeded with a wrong password"
fi
[[ ! -e "${case_dir}/plugins dir" ]] || fail "installed with a wrong password"

# No sudo at all.
case_dir="${TEST_DIR}/no-sudo"
run_deploy "${case_dir}" 0 REMOTE_SUDO=0 || fail "REMOTE_SUDO=0 deploy failed"
assert_plugin_installed "${case_dir}"
if grep -Fq 'probe' "${case_dir}/log"; then fail "probed sudo with REMOTE_SUDO=0"; fi
if grep -Fq 'privileged' "${case_dir}/log"; then fail "used sudo with REMOTE_SUDO=0"; fi

# Another backend target.
case_dir="${TEST_DIR}/arm64"
run_deploy "${case_dir}" 1 TARGET_ARCH=arm64 || fail "linux/arm64 deploy failed"
assert_plugin_installed "${case_dir}" gpx_yuuki_llmstudio_app_linux_arm64
grep -Fq 'node scripts/build-backend.mjs --targets linux/arm64' "${case_dir}/log" || fail "no linux/arm64 backend build"

# SKIP_BUILD=1 deploys the existing dist/ (for example a signed one) as it is.
case_dir="${TEST_DIR}/skip-build"
run_deploy "${case_dir}" 1 SKIP_BUILD=1 || fail "SKIP_BUILD=1 deploy failed"
if grep -Eq '^(npm|node) ' "${case_dir}/log"; then fail "built with SKIP_BUILD=1"; fi
[[ -x "${case_dir}/plugins dir/yuuki-llmstudio-app/gpx_yuuki_llmstudio_app_linux_amd64" ]] || fail "SKIP_BUILD=1: backend not installed"

# Bad settings fail before any build or connection.
for bad in "DEPLOY_HOST=" "DEPLOY_PORT=22x" "TARGET_OS=windows"; do
  case_dir="${TEST_DIR}/bad-${bad%%=*}"
  if run_deploy "${case_dir}" 1 "${bad}" 2>/dev/null; then fail "deploy succeeded with ${bad}"; fi
  [[ ! -s "${case_dir}/log" ]] || fail "${bad}: built or connected before failing"
done

# The backend binary is replaced while it runs, as it does under Grafana.
# Only Linux refuses to write a running executable ("Text file busy").
if [[ "$(uname -s)" == "Linux" ]]; then
  case_dir="${TEST_DIR}/busy-binary"
  busy_bin="${case_dir}/plugins dir/yuuki-llmstudio-app/gpx_yuuki_llmstudio_app_linux_amd64"
  mkdir -p "$(dirname "${busy_bin}")"
  cp "$(command -v sleep)" "${busy_bin}"
  "${busy_bin}" 60 &
  busy_pid=$!
  deploy_status=0
  run_deploy "${case_dir}" 1 2>/dev/null || deploy_status=$?
  kill "${busy_pid}" 2>/dev/null || true
  wait "${busy_pid}" 2>/dev/null || true
  [[ "${deploy_status}" == 0 ]] || fail "deploy failed while the backend ran"
  [[ "$(cat "${busy_bin}")" == "binary" ]] || fail "running backend not replaced"
fi

# sudo needs a password but there is neither DEPLOY_SUDO_PASSWORD nor a
# terminal (CI has no controlling terminal; skipped when run from one).
if ! { true </dev/tty; } 2>/dev/null; then
  case_dir="${TEST_DIR}/no-tty"
  if run_deploy "${case_dir}" 0 2>/dev/null; then
    fail "deploy succeeded without a password or terminal"
  fi
  if grep -Fq 'session' "${case_dir}/log"; then fail "reached ssh without a password"; fi
fi

echo 'deploy-plugin-ssh.test.sh: pass'
