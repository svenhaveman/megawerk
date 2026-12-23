#!/usr/bin/env bash
# Build the images, push them to Scaleway's registry and roll the containers.
# Runs the same from a laptop and from CI.
#
# Needs: bash, curl, docker, terraform, and SCW_ACCESS_KEY / SCW_SECRET_KEY / SCW_DEFAULT_PROJECT_ID.
# Settings: infra/terraform/terraform.tfvars, or TF_VAR_<name> in the environment (CI), e.g. TF_VAR_domain.
# Optional: TF_STATE_BUCKET and TF_STATE_REGION (see state.sh).
# Extra arguments go to the final terraform apply, e.g. -auto-approve.
set -euo pipefail

source "$(dirname "$0")/state.sh"

# The registry must exist before there is an image to run.
$tf apply -input=false -auto-approve -target=scaleway_registry_namespace.app
registry="$($tf output -raw registry)"

echo "$SCW_SECRET_KEY" | docker login "${registry%%/*}" -u nologin --password-stdin
export DOCKER_BUILDKIT=1
docker build --platform linux/amd64 -t "$registry/megawerk:$tag" "$root"
docker push "$registry/megawerk:$tag"
docker build --platform linux/amd64 -f "$root/Dockerfile.collab" -t "$registry/megawerk-collab:$tag" "$root"
docker push "$registry/megawerk-collab:$tag"

$tf apply -input=false -var "image_tag=$tag" "$@"
url="$($tf output -raw url)"

# Scaleway can report the container as deployed while it crashes on start (a failing migration, say): only call it
# done once the app answers its health check.
for attempt in $(seq 1 60); do
    if curl --silent --fail --output /dev/null --max-time 10 "$url/up"; then
        echo "Deployed $tag → $url"
        exit 0
    fi
    sleep 10
done
echo "The app at $url didn't answer /up within 10 minutes. See the container's status and logs in the Scaleway console." >&2
exit 1
