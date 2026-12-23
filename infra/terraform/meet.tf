# ---------------------------------------------------------------------------
# Meet (optional, meet_server = true): a Scaleway Instance running LiveKit
# (Apache-2.0), the media server meetings' audio and video go through.
# Media needs UDP, which Serverless Containers can't carry, hence an
# Instance. Caddy in front of it gets a Let's Encrypt certificate for
# meet_hostname and passes the signalling WebSocket to LiveKit; media flows
# straight to the Instance over UDP 50000-60000 (TCP 7881 when UDP is
# blocked, and TURN on UDP 3478 for awkward networks).
#
# MegaWerk issues the join tokens and calls LiveKit's room API with the
# shared key; LiveKit tells MegaWerk who joins and leaves (signed webhooks).
# ---------------------------------------------------------------------------

locals {
  meet = var.meet_server
}

resource "random_password" "meet" {
  length  = 48
  special = false
}

resource "scaleway_instance_ip" "meet" {
  zone  = "${var.region}-1"
  count = local.meet ? 1 : 0
}

resource "scaleway_instance_security_group" "meet" {
  zone                    = "${var.region}-1"
  count                   = local.meet ? 1 : 0
  name                    = "${var.name}-meet"
  inbound_default_policy  = "drop"
  outbound_default_policy = "accept"

  # Signalling over TLS (Caddy), and HTTP for Let's Encrypt's check.
  dynamic "inbound_rule" {
    for_each = [443, 80, 7881]
    content {
      action   = "accept"
      port     = inbound_rule.value
      protocol = "TCP"
    }
  }

  # Media, and TURN for networks that need it.
  inbound_rule {
    action     = "accept"
    port_range = "50000-60000"
    protocol   = "UDP"
  }

  inbound_rule {
    action   = "accept"
    port     = 3478
    protocol = "UDP"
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

resource "scaleway_instance_server" "meet" {
  zone              = "${var.region}-1"
  count             = local.meet ? 1 : 0
  name              = "${var.name}-meet"
  type              = var.meet_server_type
  image             = "debian_bookworm"
  ip_id             = scaleway_instance_ip.meet[0].id
  security_group_id = scaleway_instance_security_group.meet[0].id

  root_volume {
    size_in_gb = 20
  }

  user_data = {
    cloud-init = templatefile("${path.module}/meet-server.yaml.tftpl", {
      hostname    = var.meet_hostname
      key         = "megawerk"
      secret      = random_password.meet.result
      webhook_url = "${local.app_url}/internal/meet/webhook"
      livekit     = var.meet_livekit_version
      recording   = var.meet_recording
      egress      = var.meet_egress_version
      acme_email  = var.acme_email
    })
  }

  lifecycle {
    precondition {
      condition     = var.meet_hostname != ""
      error_message = "Set meet_hostname (for example meet-media.example.com) to run the Meet media server."
    }
  }
}
