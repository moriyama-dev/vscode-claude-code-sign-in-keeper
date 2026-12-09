#!/usr/bin/env bash
# Throwaway test servers for this extension, in Docker.
#
#   server.sh up [PUBKEY_FILE...]  start the SSH server (127.0.0.1 only, keys only)
#   server.sh ssh [COMMAND...]     run a command on it as the test user
#   server.sh check                claude runs there and has no sign-in
#   server.sh test                 run the integration tests inside a container
#   server.sh status               list what this script has left running
#   server.sh down                 remove containers, volumes, networks and keys
#   server.sh clean                down, then remove the image too
#
# Everything this script creates carries the label below, and down/clean only
# ever touch things with that label. The SSH keys and known_hosts file live in
# a private state folder, never in ~/.ssh.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
project=$(cd "$here/../.." && pwd)

label='moriyama.test=vscode-claude-code-sign-in-keeper'
image='local-sign-in-keeper-server:latest'
name='sign-in-keeper-server'
port="${SIGN_IN_KEEPER_TEST_PORT:-2242}"
state="${XDG_STATE_HOME:-$HOME/.local/state}/sign-in-keeper-test"
key="$state/id_ed25519"

die() {
  echo "server.sh: $*" >&2
  exit 1
}

bundled_claude_dir() {
  local dir
  dir=$(ls -d "$HOME"/.vscode-server/extensions/anthropic.claude-code-*-linux-x64 2>/dev/null | sort -V | tail -1 || true)
  if [ -n "$dir" ] && [ -x "$dir/resources/native-binary/claude" ]; then
    echo "$dir/resources/native-binary"
  fi
}

build() {
  docker build --quiet --label "$label" -t "$image" "$here" >/dev/null
}

ssh_opts() {
  echo -i "$key" -p "$port" -o IdentitiesOnly=yes -o BatchMode=yes \
    -o StrictHostKeyChecking=no -o UserKnownHostsFile="$state/known_hosts" -o LogLevel=ERROR
}

cmd_up() {
  if docker ps -a --filter "label=$label" --filter "name=^${name}$" -q | grep -q .; then
    die "already up; run 'server.sh down' first"
  fi
  if ss -ltn "sport = :$port" | grep -q LISTEN; then
    die "port $port is in use; set SIGN_IN_KEEPER_TEST_PORT"
  fi
  install -d -m 700 "$state"
  rm -f "$key" "$key.pub" "$state/known_hosts"
  ssh-keygen -q -t ed25519 -N '' -C sign-in-keeper-test -f "$key"
  local keys
  keys=$(cat "$key.pub")
  local extra
  for extra in "$@"; do
    [ -f "$extra" ] || die "no such key file: $extra"
    keys+=$'\n'$(grep -E '^(ssh-|ecdsa-)' "$extra")
  done
  build
  local mounts=()
  local claude_dir
  claude_dir=$(bundled_claude_dir)
  if [ -n "$claude_dir" ]; then
    mounts+=(-v "$claude_dir:/opt/claude:ro")
  else
    echo "server.sh: no bundled claude found; the server will have none" >&2
  fi
  docker run -d --name "$name" --label "$label" \
    -p "127.0.0.1:$port:22" \
    --cap-drop ALL \
    --cap-add CHOWN --cap-add SETUID --cap-add SETGID --cap-add SYS_CHROOT \
    --cap-add AUDIT_WRITE --cap-add KILL --cap-add NET_BIND_SERVICE \
    --cap-add DAC_OVERRIDE --cap-add FOWNER \
    --security-opt no-new-privileges \
    --pids-limit 1024 --memory 4g \
    -e AUTHORIZED_KEYS="$keys" \
    "${mounts[@]}" "$image" >/dev/null
  local i
  for i in $(seq 1 30); do
    # shellcheck disable=SC2046
    if ssh $(ssh_opts) tester@127.0.0.1 true 2>/dev/null; then
      echo "up: tester@127.0.0.1 port $port"
      return
    fi
    sleep 1
  done
  docker logs "$name" >&2 || true
  die "the server did not answer over SSH"
}

cmd_ssh() {
  [ -f "$key" ] || die "not up"
  # shellcheck disable=SC2046
  ssh $(ssh_opts) tester@127.0.0.1 "$@"
}

cmd_check() {
  cmd_ssh 'set -e
    echo "os: $(. /etc/os-release; echo "$PRETTY_NAME")"
    echo "claude: $(~/.local/bin/claude --version)"
    test ! -e ~/.claude/.credentials.json && echo "credentials file: none"
    ~/.local/bin/claude auth status --json | grep -o "\"loggedIn\": *[a-z]*"'
}

cmd_test() {
  build
  (cd "$project" && npm run --silent build && npm run --silent build:tests)
  local cache node_dir
  cache=$(readlink -f "$project/.vscode-test")
  node_dir=$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")
  # The checkout is mounted read-only and the container has no network.
  # .vscode-test is a link to a sibling folder, so mount that folder where
  # the link points to.
  docker run --rm --label "$label" --network none \
    --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges \
    --entrypoint /bin/sh \
    -v "$project:/work/project:ro" \
    -v "$cache:/work/$(basename "$(dirname "$cache")")/.vscode-test" \
    -v "$node_dir:/opt/node:ro" \
    -e HOME=/home/tester -e PATH=/opt/node/bin:/usr/local/bin:/usr/bin:/bin \
    -w /work/project "$image" \
    -c 'xvfb-run -a npx --no-install vscode-test'
}

cmd_status() {
  echo "containers:"
  docker ps -a --filter "label=$label" --format '  {{.Names}}  {{.Status}}  {{.Ports}}'
  echo "volumes:"
  docker volume ls --filter "label=$label" --format '  {{.Name}}'
  echo "networks:"
  docker network ls --filter "label=$label" --format '  {{.Name}}'
  echo "image:"
  docker images "$image" --format '  {{.Repository}}:{{.Tag}}  {{.Size}}'
  echo "keys: $([ -e "$key" ] && echo "$key" || echo none)"
}

cmd_down() {
  local ids
  ids=$(docker ps -aq --filter "label=$label")
  if [ -n "$ids" ]; then
    # shellcheck disable=SC2086
    docker rm -f -v $ids >/dev/null
  fi
  docker volume ls -q --filter "label=$label" | xargs -r docker volume rm >/dev/null
  docker network ls -q --filter "label=$label" | xargs -r docker network rm >/dev/null
  rm -f "$key" "$key.pub" "$state/known_hosts"
  rmdir "$state" 2>/dev/null || true
  local left
  left=$(docker ps -aq --filter "label=$label")
  [ -z "$left" ] || die "containers are still there: $left"
  echo "down: no containers, volumes, networks or keys left"
}

cmd_clean() {
  cmd_down
  docker rmi "$image" >/dev/null 2>&1 || true
  docker image prune -f --filter "label=$label" >/dev/null
  echo "clean: image removed"
}

command="${1:-}"
shift || true
case "$command" in
  up) cmd_up "$@" ;;
  ssh) cmd_ssh "$@" ;;
  check) cmd_check ;;
  test) cmd_test ;;
  status) cmd_status ;;
  down) cmd_down ;;
  clean) cmd_clean ;;
  *) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//' ; exit 2 ;;
esac
