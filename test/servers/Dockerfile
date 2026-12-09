# A throwaway Linux server for trying the extension against a clean machine.
# It is reached over SSH with keys only, and it also carries what a headless
# VS Code needs, so the integration tests can run inside it.
FROM ubuntu:24.04

ARG DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      openssh-server ca-certificates curl wget tar procps less \
      xvfb xauth libnss3 libatk1.0-0t64 libatk-bridge2.0-0t64 libgtk-3-0t64 \
      libgbm1 libasound2t64 libxss1 libxkbfile1 libsecret-1-0 \
 && rm -rf /var/lib/apt/lists/*

# Reuse the image's uid 1000 account under a clearer name. It has no password,
# so the only way in is an authorized key.
RUN usermod -l tester -d /home/tester -m ubuntu \
 && groupmod -n tester ubuntu \
 && passwd -d tester \
 && install -d -m 700 -o tester -g tester /home/tester/.ssh /home/tester/.local /home/tester/.local/bin

COPY sshd_config /etc/ssh/sshd_config.d/10-test-server.conf
RUN mkdir -p /run/sshd && rm -f /etc/ssh/ssh_host_*

COPY entrypoint.sh /usr/local/sbin/entrypoint.sh
EXPOSE 22
ENTRYPOINT ["/usr/local/sbin/entrypoint.sh"]
