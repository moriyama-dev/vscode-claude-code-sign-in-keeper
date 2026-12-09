#!/bin/sh
# Fresh host keys for every container, the authorized keys passed in by the
# caller, and claude on the PATH when the caller mounted one.
set -eu
ssh-keygen -A >/dev/null
if [ -n "${AUTHORIZED_KEYS:-}" ]; then
  printf '%s\n' "$AUTHORIZED_KEYS" > /home/tester/.ssh/authorized_keys
  chown tester:tester /home/tester/.ssh/authorized_keys
  chmod 600 /home/tester/.ssh/authorized_keys
fi
if [ -x /opt/claude/claude ]; then
  ln -sf /opt/claude/claude /home/tester/.local/bin/claude
fi
exec /usr/sbin/sshd -D -e
