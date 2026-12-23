# Receives mail for MegaWerk: Postfix asks the app whether an address exists, and hands it the message.
FROM debian:bookworm-slim
RUN apt-get update \
    && echo "postfix postfix/main_mailer_type select No configuration" | debconf-set-selections \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends postfix python3 ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --shell /usr/sbin/nologin megawerk
COPY deliver.py /usr/local/bin/megawerk-deliver
COPY policy.py /usr/local/bin/megawerk-policy
COPY start.sh /usr/local/bin/megawerk-mail
RUN chmod 755 /usr/local/bin/megawerk-*
EXPOSE 25
CMD ["megawerk-mail"]
