# Terraform's state, shared by deploy.sh and destroy.sh: kept in a private, versioned Object Storage bucket in the
# project, created on the first run. Sourced, not run; sets $root, $tf and $tag.
# Optional: TF_STATE_BUCKET (default <name>-tfstate-<project id prefix>), TF_STATE_REGION (default fr-par).

: "${SCW_ACCESS_KEY:?set SCW_ACCESS_KEY}"
: "${SCW_SECRET_KEY:?set SCW_SECRET_KEY}"
: "${SCW_DEFAULT_PROJECT_ID:?set SCW_DEFAULT_PROJECT_ID}"

root="$(cd "$(dirname "$0")/.." && pwd)"
tf="terraform -chdir=$root/infra/terraform"
tag="$(git -C "$root" rev-parse --short HEAD 2>/dev/null || date +%s)"
state_region="${TF_STATE_REGION:-fr-par}"
state_bucket="${TF_STATE_BUCKET:-${TF_VAR_name:-megawerk}-tfstate-${SCW_DEFAULT_PROJECT_ID:0:8}}"
s3="https://s3.$state_region.scw.cloud/$state_bucket"

# Signed S3 calls with the Scaleway key; the credentials go in on stdin, not the command line.
s3_call() {
    printf 'user = "%s:%s"\n' "$SCW_ACCESS_KEY" "$SCW_SECRET_KEY" |
        curl --config - --silent --show-error --aws-sigv4 "aws:amz:$state_region:s3" "$@"
}

# The state bucket, once: private and versioned, so an earlier state can always be brought back.
status="$(s3_call --head --output /dev/null --write-out '%{http_code}' "$s3")"
case "$status" in
    200) ;;
    404)
        echo "Creating the Terraform state bucket $state_bucket"
        s3_call --fail --request PUT "$s3" >/dev/null
        s3_call --fail --request PUT "$s3?versioning" --header 'Content-Type: application/xml' \
            --data '<VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Status>Enabled</Status></VersioningConfiguration>' >/dev/null
        ;;
    *)
        echo "Can't use the state bucket $state_bucket (HTTP $status). Is the name taken? Set TF_STATE_BUCKET." >&2
        exit 1
        ;;
esac

export AWS_ACCESS_KEY_ID="$SCW_ACCESS_KEY" AWS_SECRET_ACCESS_KEY="$SCW_SECRET_KEY"
$tf init -input=false -reconfigure -backend-config="bucket=$state_bucket" -backend-config="region=$state_region" \
    -backend-config="endpoints={s3=\"https://s3.$state_region.scw.cloud\"}" >/dev/null
