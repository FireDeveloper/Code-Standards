#!/bin/sh
#& Create the GitHub release for a tag and attach the packaged zip.
#
# Expects the GitHub CLI on PATH, GH_TOKEN and GH_REPO in the environment, and release_notes.md written already (see release_notes.sh).
#
# Usage: ci/scripts/create_release.sh <tag> <file.zip> [notes-file]

set -eu

tag="${1:?usage: create_release.sh <tag> <file.zip> [notes-file]}"        # tag being released
zip_name="${2:?usage: create_release.sh <tag> <file.zip> [notes-file]}"   # asset produced by the package job
notes="${3:-release_notes.md}"                                            # notes file for the description
plugin_name="${PLUGIN_NAME:-code-standards}"                              # plugin name, shown in the release title

#? Without --verify-tag the CLI creates a missing tag on the default branch, and the release would then name a commit nobody validated.
echo "Creating GitHub release for $tag..."    # progress line for the job log
gh release create "$tag" "$zip_name" \
    --verify-tag \
    --title "${plugin_name} ${tag}" \
    --notes-file "$notes"
