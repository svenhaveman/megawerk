# ---------------------------------------------------------------------------
# Incoming mail (optional, mail_server = true): a small Instance running
# Postfix as the MX. It asks MegaWerk whether each recipient has a mailbox
# while the sender is still connected (so unknown addresses are refused,
# not bounced later), then hands every message to MegaWerk's inbound
# endpoint with the client's address, HELO and envelope sender, from which
# MegaWerk checks SPF, DKIM and DMARC itself.
#
# It never sends mail out: outgoing mail stays on Scaleway TEM (or your
# SMTP), DKIM-signed by MegaWerk. So the Instance needs only inbound port
# 25, which Scaleway doesn't block.
#
# With mail_apps = true it also serves desktop and phone mail apps: the
# app's own image runs `mail:serve imap` (993) and `mail:serve smtp` (465)
# with a Let's Encrypt certificate for mail_hostname. It reads the image
# tag at creation; replace the Instance (or pull and restart the units)
# to move the mail apps' servers to a newer release.
# ---------------------------------------------------------------------------

locals {
  mail_server = var.mail_server
  # The domain mailboxes get addresses on: self-hosted, your own; MegaWerk Cloud, the one each organization's subdomain sits under.
  mailbox_domain = var.mailbox_domain
  mail_apps      = local.mail_server && var.mail_apps
  # The app's settings, for the IMAP and SMTP servers running its image on the mail server.
  # Not the platform's other secrets: this Instance is open to the internet, and its user data can be read on it.
  mail_app_unneeded = ["CRON_TOKEN", "COLLAB_SECRET", "MAIL_INBOUND_SECRET", "MEGAWERK_MEET_KEY", "MEGAWERK_MEET_SECRET", "PASSPORT_PRIVATE_KEY", "PASSPORT_PUBLIC_KEY", "SCW_SECRET_KEY"]
  mail_app_env = join("\n", [
    for name, value in merge(local.env, local.secret_env, var.domain != "" ? { APP_URL = "https://${var.domain}" } : {}) : "${name}=${value}"
    if !contains(local.mail_app_unneeded, name)
  ])
  dkim_public = replace(replace(replace(tls_private_key.dkim.public_key_pem, "-----BEGIN PUBLIC KEY-----", ""), "-----END PUBLIC KEY-----", ""), "\n", "")
}

resource "random_password" "mail_inbound" {
  length  = 48
  special = false
}

# The platform's DKIM key, for the mailbox domain and every subdomain of it.
resource "tls_private_key" "dkim" {
  algorithm = "RSA"
  rsa_bits  = 2048
}

resource "scaleway_instance_ip" "mail" {
  zone  = "${var.region}-1"
  count = local.mail_server ? 1 : 0
}

resource "scaleway_instance_security_group" "mail" {
  zone                    = "${var.region}-1"
  count                   = local.mail_server ? 1 : 0
  name                    = "${var.name}-mail"
  inbound_default_policy  = "drop"
  outbound_default_policy = "accept"

  inbound_rule {
    action   = "accept"
    port     = 25
    protocol = "TCP"
  }

  # Mail apps: IMAP and SMTP submission over TLS, and HTTP for Let's Encrypt's check.
  dynamic "inbound_rule" {
    for_each = local.mail_apps ? [993, 465, 80] : []
    content {
      action   = "accept"
      port     = inbound_rule.value
      protocol = "TCP"
    }
  }

  dynamic "inbound_rule" {
    for_each = var.ssh_allowed_cidr != "" ? [var.ssh_allowed_cidr] : []
    content {
      action   = "accept"
      port     = 22
      protocol = "TCP"
      ip_range = inbound_rule.value
    }
  }
}

resource "scaleway_instance_server" "mail" {
  zone              = "${var.region}-1"
  count             = local.mail_server ? 1 : 0
  name              = "${var.name}-mail"
  type              = var.mail_server_type
  image             = "debian_bookworm"
  ip_id             = scaleway_instance_ip.mail[0].id
  security_group_id = scaleway_instance_security_group.mail[0].id

  root_volume {
    size_in_gb = 20
  }

  user_data = {
    cloud-init = templatefile("${path.module}/mail-server.yaml.tftpl", {
      hostname       = var.mail_hostname
      inbound_url    = "${local.app_url}/internal/mail/inbound"
      recipient_url  = "${local.app_url}/internal/mail/recipient"
      inbound_secret = random_password.mail_inbound.result
      mail_apps      = local.mail_apps
      app_env        = local.mail_app_env
      image          = local.image
      registry       = split("/", scaleway_registry_namespace.app.endpoint)[0]
      registry_key   = scaleway_iam_api_key.app.secret_key
      acme_email     = var.acme_email
    })
  }

  lifecycle {
    precondition {
      condition     = var.mail_hostname != ""
      error_message = "Set mail_hostname (for example mx.example.com) to run the mail server."
    }
  }
}

# The Instance's address resolves back to its name, as receiving servers expect of an MX.
# Create the A record (see mail_server_dns_records) before applying this, or the check fails.
resource "scaleway_instance_ip_reverse_dns" "mail" {
  zone    = "${var.region}-1"
  count   = local.mail_server && var.mail_reverse_dns ? 1 : 0
  ip_id   = scaleway_instance_ip.mail[0].id
  reverse = var.mail_hostname
  # The check that the name points back at the address needs the A record first, when Terraform writes it.
  depends_on = [scaleway_domain_record.mail_server]
}
