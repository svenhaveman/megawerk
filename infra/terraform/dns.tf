# DNS for MegaWerk's own address, when Scaleway hosts the domain's zone (Domains and DNS → add it as an external
# domain, then point its nameservers at Scaleway). Terraform then writes the record and links the address to the
# container in one apply. Without dns_zone, add the CNAME at your DNS provider yourself (the container_domain output).
locals {
  dns  = var.dns_zone != "" && var.domain != ""
  apex = var.domain == var.dns_zone
  # People type www. too: it gets its own record and link, and the app sends it on to the real address.
  www = local.dns && local.apex
  # The container's own name, e.g. megawerkabc123-megawerk-web.functions.fnc.fr-par.scw.cloud.
  container_host = trimprefix(scaleway_container.web.public_endpoint, "https://")
}

resource "scaleway_domain_record" "web" {
  count      = local.dns ? 1 : 0
  project_id = local.project_id
  dns_zone   = var.dns_zone
  name       = local.apex ? "" : trimsuffix(var.domain, ".${var.dns_zone}")
  # A domain's root can't hold a CNAME; Scaleway's ALIAS answers with the container's addresses instead.
  type = local.apex ? "ALIAS" : "CNAME"
  data = "${local.container_host}."
  ttl  = 300

  lifecycle {
    precondition {
      condition     = local.apex || endswith(var.domain, ".${var.dns_zone}")
      error_message = "domain must be dns_zone itself or a name under it."
    }
  }
}

resource "scaleway_domain_record" "www" {
  count      = local.www ? 1 : 0
  project_id = local.project_id
  dns_zone   = var.dns_zone
  name       = "www"
  type       = "CNAME"
  data       = "${local.container_host}."
  ttl        = 300
}

resource "scaleway_container_domain" "www" {
  region       = var.region
  count        = local.www ? 1 : 0
  container_id = scaleway_container.web.id
  hostname     = "www.${var.domain}"
  depends_on   = [scaleway_domain_record.www]
}

# Meet's media server, when its name sits in the zone Scaleway hosts. Otherwise add the A record from the
# meet_dns_records output at your DNS provider yourself.
resource "scaleway_domain_record" "meet" {
  count      = var.dns_zone != "" && local.meet && endswith(var.meet_hostname, ".${var.dns_zone}") ? 1 : 0
  project_id = local.project_id
  dns_zone   = var.dns_zone
  name       = trimsuffix(var.meet_hostname, ".${var.dns_zone}")
  type       = "A"
  data       = scaleway_instance_ip.meet[0].address
  ttl        = 300
}

# Outgoing mail's domain (mail_domain, for example notify.example.com), when it sits in the zone Scaleway hosts:
# the SPF, DKIM, DMARC and MX records Transactional Email checks before it sends. Otherwise add the records from
# the mail_dns_records output at your DNS provider yourself.
locals {
  tem_dns = local.mail && var.dns_zone != "" && endswith(var.mail_domain, ".${var.dns_zone}")
  # The records' names relative to the zone: TEM gives them relative to the mail domain.
  tem_name = trimsuffix(var.mail_domain, ".${var.dns_zone}")
  tem_relative = local.tem_dns ? {
    dkim  = "${trimsuffix(trimsuffix(scaleway_tem_domain.mail[0].dkim_name, "."), ".${var.mail_domain}")}.${local.tem_name}"
    dmarc = "${trimsuffix(trimsuffix(scaleway_tem_domain.mail[0].dmarc_name, "."), ".${var.mail_domain}")}.${local.tem_name}"
  } : {}
}

resource "scaleway_domain_record" "tem_spf" {
  count      = local.tem_dns ? 1 : 0
  project_id = local.project_id
  dns_zone   = var.dns_zone
  name       = local.tem_name
  type       = "TXT"
  data       = scaleway_tem_domain.mail[0].spf_value
  ttl        = 3600
}

resource "scaleway_domain_record" "tem_dkim" {
  count      = local.tem_dns ? 1 : 0
  project_id = local.project_id
  dns_zone   = var.dns_zone
  name       = local.tem_relative.dkim
  type       = "TXT"
  data       = scaleway_tem_domain.mail[0].dkim_config
  ttl        = 3600
}

resource "scaleway_domain_record" "tem_dmarc" {
  count      = local.tem_dns ? 1 : 0
  project_id = local.project_id
  dns_zone   = var.dns_zone
  name       = local.tem_relative.dmarc
  type       = "TXT"
  data       = scaleway_tem_domain.mail[0].dmarc_config
  ttl        = 3600
}

# Replies to no-reply@ go nowhere, on purpose: TEM's blackhole.
resource "scaleway_domain_record" "tem_mx" {
  count      = local.tem_dns ? 1 : 0
  project_id = local.project_id
  dns_zone   = var.dns_zone
  name       = local.tem_name
  type       = "MX"
  data       = scaleway_tem_domain.mail[0].mx_config
  priority   = scaleway_tem_domain.mail[0].mx_priority
  ttl        = 3600
}

# Incoming mail, when the names sit in the zone Scaleway hosts: the mail server's address, the MX for the mailbox
# domain (MegaWerk Cloud: every team's {team}.megawerk.eu, through a wildcard), and the key MegaWerk signs those
# addresses' mail with. Otherwise add the records from the mail_server_dns_records output yourself.
locals {
  in_zone      = { for key, name in { host = var.mail_hostname, mailbox = var.mailbox_domain } : key => var.dns_zone != "" && (name == var.dns_zone || endswith(name, ".${var.dns_zone}")) }
  relative     = { for key, name in { host = var.mail_hostname, mailbox = var.mailbox_domain } : key => name == var.dns_zone ? "" : trimsuffix(name, ".${var.dns_zone}") }
  mx_name      = var.edition == "cloud" ? join(".", compact(["*", local.relative.mailbox])) : local.relative.mailbox
  mailbox_dkim = join(".", compact(["megawerk._domainkey", local.relative.mailbox]))
}

resource "scaleway_domain_record" "mail_server" {
  count      = local.mail_server && local.in_zone.host ? 1 : 0
  project_id = local.project_id
  dns_zone   = var.dns_zone
  name       = local.relative.host
  type       = "A"
  data       = scaleway_instance_ip.mail[0].address
  ttl        = 3600
}

resource "scaleway_domain_record" "mailbox_mx" {
  count      = local.mail_server && local.in_zone.host && local.in_zone.mailbox ? 1 : 0
  project_id = local.project_id
  dns_zone   = var.dns_zone
  name       = local.mx_name
  type       = "MX"
  data       = "${var.mail_hostname}."
  priority   = 10
  ttl        = 3600
}

resource "scaleway_domain_record" "mailbox_dkim" {
  count      = var.mailbox_domain != "" && local.in_zone.mailbox ? 1 : 0
  project_id = local.project_id
  dns_zone   = var.dns_zone
  name       = local.mailbox_dkim
  type       = "TXT"
  data       = "v=DKIM1; k=rsa; p=${local.dkim_public}"
  ttl        = 3600
}
