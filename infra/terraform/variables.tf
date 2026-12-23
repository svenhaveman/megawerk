variable "region" {
  description = "Scaleway region for everything except Transactional Email (Paris only): fr-par, nl-ams or pl-waw."
  type        = string
  default     = "fr-par"
}

variable "name" {
  description = "Prefix for every resource."
  type        = string
  default     = "megawerk"
}

variable "domain" {
  description = "Custom hostname, e.g. megawerk.example.com (CNAME it to container_domain first). Empty uses the Scaleway endpoint and turns real-time collaboration off."
  type        = string
  default     = ""
}

variable "dns_zone" {
  description = "A domain whose DNS Scaleway hosts (Domains and DNS, added as an external domain), e.g. example.com. Set it and Terraform writes domain's record itself (ALIAS for the domain's root, CNAME below it, plus www for a root domain). Empty: add the CNAME at your DNS provider."
  type        = string
  default     = ""
}

variable "allow_destroy" {
  description = "Set only by infra/destroy.sh: lets Terraform delete the Drive bucket with every file in it."
  type        = bool
  default     = false
}

variable "image_tag" {
  description = "Tag of the image in the registry to run."
  type        = string
  default     = "latest"
}

variable "min_scale" {
  type    = number
  default = 1
}

variable "max_scale" {
  type    = number
  default = 5
}

variable "db_node_type" {
  type    = string
  default = "DB-DEV-S"
}

variable "mail_from_address" {
  type    = string
  default = "no-reply@example.com"
}

variable "edition" {
  description = "\"self-hosted\": one organization, invite-only after set-up. \"cloud\": open sign-up, one organization per company."
  type        = string
  default     = "self-hosted"

  validation {
    condition     = contains(["self-hosted", "cloud"], var.edition)
    error_message = "edition must be \"self-hosted\" or \"cloud\"."
  }
}

variable "platform_admins" {
  description = "Cloud only: comma-separated sign-in addresses of the people who run the service. Only they open the platform console at /platform (every organization, usage, pausing sign-ups)."
  type        = string
  default     = ""
}

variable "source_url" {
  description = "Where users can get the source code (AGPL-3.0 §13). Point it at your fork if you run modified code."
  type        = string
  default     = "https://github.com/svenhaveman/megawerk"
}

variable "mail_domain" {
  description = "Domain to send email from via Scaleway Transactional Email, e.g. mail.example.com. Empty disables outgoing mail; invitations then show a link to share by hand."
  type        = string
  default     = ""
}

variable "mailbox_domain" {
  description = "The domain mailboxes get addresses on. Self-hosted: your own (for example example.com). MegaWerk Cloud: the domain each organization's subdomain sits under (megawerk.eu). Empty: self-hosted uses the app's host, cloud uses megawerk.eu."
  type        = string
  default     = ""
}

variable "mail_server" {
  description = "Run an MX (Postfix on a Scaleway Instance) that receives mail for MegaWerk's mailboxes."
  type        = bool
  default     = false
}

variable "mail_hostname" {
  description = "The mail server's name, for example mx.example.com: the MX target, with an A record to the server's address."
  type        = string
  default     = ""
}

variable "mail_server_type" {
  type    = string
  default = "DEV1-S"
}

variable "mail_reverse_dns" {
  description = "Point the server's address back at mail_hostname. Turn on once the A record from mail_server_dns_records exists."
  type        = bool
  default     = false
}

variable "mail_apps" {
  description = "Let desktop and phone mail apps in: IMAP (993) and SMTP submission (465) on the mail server, with a Let's Encrypt certificate for mail_hostname. Needs mail_server."
  type        = bool
  default     = false
}

variable "acme_email" {
  description = "Where Let's Encrypt writes about the mail server's certificate (optional)."
  type        = string
  default     = ""
}

variable "ssh_allowed_cidr" {
  description = "Where SSH to the mail server may come from (for example 203.0.113.7/32). Empty: no SSH."
  type        = string
  default     = ""
}

variable "meet_server" {
  description = "Run the Meet media server (LiveKit on a Scaleway Instance) for video meetings."
  type        = bool
  default     = false
}

variable "meet_hostname" {
  description = "The media server's name, for example meet-media.example.com, with an A record to the server's address (see meet_dns_records)."
  type        = string
  default     = ""
}

variable "meet_server_type" {
  description = "Media forwarding is mostly network and some CPU; scale up for many meetings at once."
  type        = string
  default     = "PRO2-XS"
}

variable "meet_livekit_version" {
  description = "The livekit/livekit-server image tag."
  type        = string
  default     = "v1.13.11"
}

variable "meet_recording" {
  description = "Run LiveKit Egress next to the media server so hosts can record meetings into Drive (needs more CPU: pick a bigger meet_server_type)."
  type        = bool
  default     = false
}

variable "meet_egress_version" {
  description = "The livekit/egress image tag."
  type        = string
  default     = "v1.10.0"
}

