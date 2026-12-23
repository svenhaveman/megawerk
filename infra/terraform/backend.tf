# State lives in a private, versioned Scaleway Object Storage bucket, so a deploy from CI and one from a laptop see
# the same infrastructure. infra/deploy.sh creates the bucket on first use and passes its name:
#   terraform init -backend-config="bucket=<name>"
# Credentials: AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY set to your Scaleway access and secret key.
terraform {
  backend "s3" {
    key                         = "megawerk.tfstate"
    region                      = "fr-par"
    endpoints                   = { s3 = "https://s3.fr-par.scw.cloud" }
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
  }
}
