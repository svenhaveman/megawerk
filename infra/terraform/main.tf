data "scaleway_account_project" "current" {}

locals {
  # Real-time collaboration needs the app's own domain, so the two containers can find each other without a cycle.
  collab      = var.domain != ""
  mail        = var.mail_domain != ""
  project_id  = data.scaleway_account_project.current.id
  s3_endpoint = "https://s3.${var.region}.scw.cloud"
  endpoint    = scaleway_container.web.public_endpoint
  app_url     = var.domain != "" ? "https://${var.domain}" : (startswith(local.endpoint, "https://") ? local.endpoint : "https://${local.endpoint}")
}

# ---------------------------------------------------------------------------
# File storage: one bucket, objects keyed users/{id}/{ulid}. Object Storage
# scales without capacity planning; the app never proxies file bytes.
# ---------------------------------------------------------------------------

resource "scaleway_object_bucket" "drive" {
  region = var.region
  name   = "${var.name}-drive-${random_id.suffix.hex}"
  # Only infra/destroy.sh empties it, files and earlier versions, so it can be deleted.
  force_destroy = var.allow_destroy

  versioning {
    enabled = true
  }

  cors_rule {
    allowed_methods = ["GET", "PUT", "HEAD"]
    allowed_origins = var.domain != "" ? ["https://${var.domain}"] : ["*"]
    allowed_headers = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3600
  }

  lifecycle_rule {
    id      = "expire-old-versions"
    enabled = true

    abort_incomplete_multipart_upload_days = 2

    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }
}

resource "scaleway_object_bucket_acl" "drive" {
  region = var.region
  bucket = scaleway_object_bucket.drive.id
  acl    = "private"
}

resource "random_id" "suffix" {
  byte_length = 3
  # Bucket and registry names are unique across regions: a move gets new ones instead of waiting for the old to free up.
  keepers = { region = var.region }
}

# ---------------------------------------------------------------------------
# Database: managed PostgreSQL with automatic backups, reachable only from
# the private network the containers join.
# ---------------------------------------------------------------------------

resource "scaleway_vpc_private_network" "app" {
  region = var.region
  name   = "${var.name}-pn"
}

resource "random_password" "db" {
  length           = 32
  special          = true
  override_special = "-_"
  min_special      = 1
  min_upper        = 1
  min_lower        = 1
  min_numeric      = 1
}

resource "scaleway_rdb_instance" "db" {
  region            = var.region
  name              = "${var.name}-db"
  engine            = "PostgreSQL-16"
  node_type         = var.db_node_type
  is_ha_cluster     = false
  disable_backup    = false
  volume_type       = "sbs_5k"
  volume_size_in_gb = 10
  user_name         = "${var.name}_admin"
  password          = random_password.db.result

  private_network {
    pn_id       = scaleway_vpc_private_network.app.id
    enable_ipam = true
  }
}

resource "scaleway_rdb_database" "app" {
  region      = var.region
  instance_id = scaleway_rdb_instance.db.id
  name        = var.name
}

resource "scaleway_rdb_privilege" "app" {
  region        = var.region
  instance_id   = scaleway_rdb_instance.db.id
  user_name     = scaleway_rdb_instance.db.user_name
  database_name = scaleway_rdb_database.app.name
  permission    = "all"
}

# ---------------------------------------------------------------------------
# Credentials the app uses to reach the bucket.
# ---------------------------------------------------------------------------

# IAM lives at organization level; the provider can't tell which organization without SCW_DEFAULT_ORGANIZATION_ID.
resource "scaleway_iam_application" "app" {
  name            = "${var.name}-app"
  organization_id = data.scaleway_account_project.current.organization_id
}

resource "scaleway_iam_policy" "app_storage" {
  name            = "${var.name}-app-storage"
  organization_id = data.scaleway_account_project.current.organization_id
  application_id  = scaleway_iam_application.app.id

  rule {
    project_ids = [local.project_id]
    # The mail server pulls the app's image to serve IMAP and SMTP for mail apps.
    # MegaWerk Cloud adds organizations' own web addresses to its container (Admin console → Web address).
    # TransactionalEmailFullAccess: SMTP sending, and adding organizations' own mail domains to TEM (Admin console → Mail domains).
    permission_set_names = concat(["ObjectStorageFullAccess"], local.mail ? ["TransactionalEmailFullAccess"] : [], var.mail_apps ? ["ContainerRegistryReadOnly"] : [], var.edition == "cloud" ? ["ContainersFullAccess"] : [])
  }
}

resource "scaleway_iam_api_key" "app" {
  application_id     = scaleway_iam_application.app.id
  default_project_id = local.project_id
  description        = "${var.name} app: object storage"
}

# ---------------------------------------------------------------------------
# Outgoing mail (optional). After apply, add the DNS records from the
# mail_dns_records output so the domain verifies.
# ---------------------------------------------------------------------------

resource "scaleway_tem_domain" "mail" {
  count = local.mail ? 1 : 0
  # Transactional Email only runs in Paris; it sends for an app in any region.
  region     = "fr-par"
  name       = var.mail_domain
  accept_tos = true # Applying this accepts Scaleway's Transactional Email terms.
}

resource "random_bytes" "app_key" {
  length = 32
}

resource "random_password" "collab" {
  length  = 48
  special = false
}

# Signs the access tokens AI assistants get (MCP). Replacing it signs every assistant out; they renew by signing in again.
resource "tls_private_key" "passport" {
  algorithm = "RSA"
  rsa_bits  = 4096
}

resource "random_password" "cron" {
  length  = 48
  special = false
}

# ---------------------------------------------------------------------------
# Compute: serverless containers scale out on request load.
# ---------------------------------------------------------------------------

resource "scaleway_registry_namespace" "app" {
  region    = var.region
  name      = "${var.name}-${random_id.suffix.hex}"
  is_public = false
}

resource "scaleway_container_namespace" "app" {
  region = var.region
  name   = var.name
}

locals {
  env = {
    APP_NAME                    = "MegaWerk"
    APP_ENV                     = "production"
    APP_DEBUG                   = "false"
    LOG_CHANNEL                 = "stderr"
    DB_CONNECTION               = "pgsql"
    DB_HOST                     = scaleway_rdb_instance.db.private_network[0].ip
    DB_PORT                     = tostring(scaleway_rdb_instance.db.private_network[0].port)
    DB_DATABASE                 = scaleway_rdb_database.app.name
    DB_USERNAME                 = scaleway_rdb_instance.db.user_name
    DB_SSLMODE                  = "require"
    SESSION_DRIVER              = "database"
    SESSION_SECURE_COOKIE       = "true"
    CACHE_STORE                 = "database"
    QUEUE_CONNECTION            = "sync"
    DRIVE_DISK                  = "s3"
    FILESYSTEM_DISK             = "s3"
    AWS_DEFAULT_REGION          = var.region
    AWS_BUCKET                  = scaleway_object_bucket.drive.name
    AWS_ENDPOINT                = local.s3_endpoint
    AWS_USE_PATH_STYLE_ENDPOINT = "false"
    MEGAWERK_EDITION            = var.edition
    MEGAWERK_PLATFORM_ADMINS    = var.edition == "cloud" ? var.platform_admins : ""
    COLLAB_URL                  = local.collab ? "wss://${trimprefix(scaleway_container.collab[0].public_endpoint, "https://")}" : ""
    # Only Scaleway's edge can reach the container.
    TRUSTED_PROXIES     = "*"
    MEGAWERK_SOURCE_URL = var.source_url
    MAIL_MAILER         = local.mail ? "smtp" : "log"
    MAIL_HOST           = local.mail ? scaleway_tem_domain.mail[0].smtp_host : ""
    MAIL_PORT           = local.mail ? tostring(scaleway_tem_domain.mail[0].smtp_port) : ""
    MAIL_USERNAME       = local.mail ? scaleway_tem_domain.mail[0].smtps_auth_user : ""
    MAIL_FROM_ADDRESS   = local.mail ? "no-reply@${var.mail_domain}" : var.mail_from_address
    MAIL_DOMAIN         = var.edition == "self-hosted" ? var.mailbox_domain : ""
    MAIL_CLOUD_DOMAIN   = var.edition == "cloud" && var.mailbox_domain != "" ? var.mailbox_domain : "megawerk.eu"
    MAIL_DKIM_DOMAIN    = var.mailbox_domain
    MAIL_DKIM_SELECTOR  = "megawerk"
    MAIL_MX_HOST        = var.mail_hostname
    MAIL_IMAP_HOST      = var.mail_apps ? var.mail_hostname : ""
    MAIL_SPF            = local.mail ? scaleway_tem_domain.mail[0].spf_config : ""
    # Organizations' own mail domains: the app adds them to Transactional Email in this project (with SCW_SECRET_KEY).
    SCW_PROJECT_ID = local.mail ? local.project_id : ""
    # Organizations' own web addresses: the app finds its container by name (its ID would be a cycle).
    SCW_REGION                 = var.region
    SCW_CONTAINER_NAMESPACE_ID = var.edition == "cloud" ? scaleway_container_namespace.app.id : ""
    SCW_CONTAINER_NAME         = "${var.name}-web"
    # Meet: browsers connect to the media server; the app calls its room API at the same address.
    MEGAWERK_MEET_URL = local.meet ? "wss://${var.meet_hostname}" : ""
    MEGAWERK_MEET_KEY = local.meet ? "megawerk" : ""
  }

  secret_env = {
    APP_KEY               = "base64:${random_bytes.app_key.base64}"
    DB_PASSWORD           = random_password.db.result
    CRON_TOKEN            = random_password.cron.result
    COLLAB_SECRET         = random_password.collab.result
    MAIL_PASSWORD         = local.mail ? scaleway_iam_api_key.app.secret_key : ""
    AWS_ACCESS_KEY_ID     = scaleway_iam_api_key.app.access_key
    AWS_SECRET_ACCESS_KEY = scaleway_iam_api_key.app.secret_key
    MAIL_INBOUND_SECRET   = random_password.mail_inbound.result
    MAIL_DKIM_PRIVATE_KEY = base64encode(tls_private_key.dkim.private_key_pem)
    SCW_SECRET_KEY        = var.edition == "cloud" || local.mail ? scaleway_iam_api_key.app.secret_key : ""
    MEGAWERK_MEET_SECRET  = local.meet ? random_password.meet.result : ""
    # AI assistants (MCP): the OAuth server signs access tokens with this key pair (Laravel Passport).
    PASSPORT_PRIVATE_KEY = base64encode(tls_private_key.passport.private_key_pem)
    PASSPORT_PUBLIC_KEY  = base64encode(tls_private_key.passport.public_key_pem)
  }

  image        = "${scaleway_registry_namespace.app.endpoint}/megawerk:${var.image_tag}"
  collab_image = "${scaleway_registry_namespace.app.endpoint}/megawerk-collab:${var.image_tag}"
}

resource "scaleway_container" "web" {
  region                 = var.region
  name                   = "${var.name}-web"
  namespace_id           = scaleway_container_namespace.app.id
  image                  = local.image
  port                   = 8080
  cpu_limit              = 1000
  memory_limit_bytes     = 2 * 1024 * 1024 * 1024
  min_scale              = var.min_scale
  max_scale              = var.max_scale
  timeout                = 300
  privacy                = "public"
  protocol               = "http1"
  https_connections_only = true
  private_network_id     = scaleway_vpc_private_network.app.id

  liveness_probe {
    http {
      path = "/up"
    }
    failure_threshold = 3
    interval          = "10s"
    timeout           = "5s"
  }

  startup_probe {
    http {
      path = "/up"
    }
    failure_threshold = 30
    interval          = "10s"
    timeout           = "5s"
  }

  environment_variables        = merge(local.env, var.domain != "" ? { APP_URL = "https://${var.domain}" } : {})
  secret_environment_variables = local.secret_env
}

resource "scaleway_container_domain" "web" {
  region       = var.region
  count        = var.domain != "" ? 1 : 0
  container_id = scaleway_container.web.id
  hostname     = var.domain
  # Scaleway only links an address that already points at the container (see dns.tf).
  depends_on = [scaleway_domain_record.web]
}

# Real-time collaboration (Docs). One instance holds each open document in
# memory; running more needs the Redis extension so instances share updates.
resource "scaleway_container" "collab" {
  region             = var.region
  count              = local.collab ? 1 : 0
  name               = "${var.name}-collab"
  namespace_id       = scaleway_container_namespace.app.id
  image              = local.collab_image
  port               = 8080
  cpu_limit          = 500
  memory_limit_bytes = 1024 * 1024 * 1024
  min_scale          = 1
  max_scale          = 1
  timeout            = 900
  privacy            = "public"
  protocol           = "http1"

  liveness_probe {
    http {
      path = "/health"
    }
    failure_threshold = 3
    interval          = "10s"
    timeout           = "5s"
  }

  environment_variables        = { COLLAB_APP_URL = "https://${var.domain}" }
  secret_environment_variables = { COLLAB_SECRET = random_password.collab.result }
}

# Laravel's scheduler, ticked every minute by Scaleway (see routes/internal.php).
resource "scaleway_container_trigger" "schedule" {
  region       = var.region
  name         = "${var.name}-schedule"
  container_id = scaleway_container.web.id

  cron {
    schedule = "* * * * *"
    timezone = "Europe/Paris"
    headers  = { Authorization = "Bearer ${random_password.cron.result}" }
  }

  destination_config {
    http_method = "post"
    http_path   = "/internal/schedule"
  }
}
