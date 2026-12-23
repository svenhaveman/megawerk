#!/usr/bin/env bash
# Take MegaWerk off Scaleway: deletes everything Terraform made, the database and every file in Drive included.
# There is no undo. A later deploy.sh builds it all again, empty. DNS records you added by hand stay.
# Runs the same from a laptop and from CI.
#
# Needs: bash, curl, terraform, and the same keys and settings as deploy.sh.
# Extra arguments go to terraform destroy, e.g. -auto-approve.
set -euo pipefail

source "$(dirname "$0")/state.sh"

# The Drive bucket keeps files and their earlier versions; Terraform only empties it once that's allowed in its state.
# (On a second run, after a first one stopped halfway, it may be gone already.)
if $tf state list | grep -qx 'scaleway_object_bucket.drive'; then
    $tf apply -input=false -auto-approve -target=scaleway_object_bucket.drive -var allow_destroy=true
fi
$tf destroy -input=false -var allow_destroy=true "$@"
echo "MegaWerk is off Scaleway. Only the Terraform state bucket is left."
