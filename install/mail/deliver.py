#!/usr/bin/env python3
"""Postfix's pipe(8) runs this for every accepted message: the message on stdin, the envelope as arguments.

Exit codes follow sysexits: 0 delivered, 67 no such user (bounce), 75 try again later.
"""
import json
import sys
import urllib.error
import urllib.parse
import urllib.request

EX_NOUSER, EX_TEMPFAIL = 67, 75

config = json.load(open("/etc/megawerk/mail.json"))
# --ip=, --helo= and --sender= (empty for bounces), then the recipient.
options = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)
recipients = [a for a in sys.argv[1:] if not a.startswith("--")]
query = urllib.parse.urlencode([("to[]", r) for r in recipients] + [(k, options.get(k, "")) for k in ("ip", "helo", "sender")])
request = urllib.request.Request(
    config["url"] + "/inbound?" + query,
    data=sys.stdin.buffer.read(),
    method="POST",
    headers={"Authorization": "Bearer " + config["secret"], "Content-Type": "message/rfc822", "Accept": "application/json"},
)
try:
    urllib.request.urlopen(request, timeout=120).read()
except urllib.error.HTTPError as error:
    if error.code == 404:
        print("No such mailbox", file=sys.stderr)
        sys.exit(EX_NOUSER)
    print("MegaWerk answered %d" % error.code, file=sys.stderr)
    sys.exit(EX_TEMPFAIL)
except Exception as error:
    print("MegaWerk unreachable: %s" % error, file=sys.stderr)
    sys.exit(EX_TEMPFAIL)
