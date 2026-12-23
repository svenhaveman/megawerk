#!/usr/bin/env python3
"""A Postfix policy service (SMTPD_POLICY_README): at RCPT TO, ask MegaWerk whether the address has a mailbox."""
import json
import sys
import urllib.error
import urllib.parse
import urllib.request

config = json.load(open("/etc/megawerk/mail.json"))
LATER = "DEFER_IF_PERMIT 4.3.0 Mailbox lookup failed, try again later"


def decide(attributes):
    if attributes.get("protocol_state") != "RCPT":
        return "DUNNO"
    recipient = attributes.get("recipient", "")
    request = urllib.request.Request(
        config["url"] + "/recipient?" + urllib.parse.urlencode({"address": recipient}),
        headers={"Authorization": "Bearer " + config["secret"], "Accept": "application/json"},
    )
    try:
        urllib.request.urlopen(request, timeout=10).read()
        return "DUNNO"
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return "REJECT 5.1.1 <%s>: Recipient address rejected: no such mailbox" % recipient
        return LATER
    except Exception:
        return LATER


attributes = {}
for line in sys.stdin:
    line = line.rstrip("\n")
    if line == "":
        sys.stdout.write("action=%s\n\n" % decide(attributes))
        sys.stdout.flush()
        attributes = {}
    elif "=" in line:
        name, value = line.split("=", 1)
        attributes[name] = value
