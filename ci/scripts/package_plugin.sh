#!/bin/sh
#& Package the installable plugin as a zip.
#
# Ships everything a plugin install needs (manifests, hooks, skills, bin/ and the canonical .clang-format) and leaves out VCS and CI scaffolding.
#
# Usage: ci/scripts/package_plugin.sh <output.zip>

set -eu

zip_name="${1:?usage: package_plugin.sh <output.zip>}"   # artifact to produce

#- Zip the repo, excluding what an installed plugin never needs
zip -r "$zip_name" . \
    -x '.git/*' \
    -x './*.zip' \
    -x '.github/*' \
    -x 'ci/*'

echo "Packaged $zip_name"    # confirm the artifact name in the job log
