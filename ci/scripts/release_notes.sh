#!/bin/sh
#& Release notes - build release_notes.md for the tag being released.
#
# Notes cover the commits since the previous tag, plus the install and update instructions shown on the release page.
#
# Usage: ci/scripts/release_notes.sh <tag> [output-file]

set -eu

tag="${1:?usage: release_notes.sh <tag> [output-file]}"      # tag being released
out="${2:-release_notes.md}"                                 # where to write the notes
plugin_name="${PLUGIN_NAME:-code-standards}"                 # plugin + marketplace name
repo="${GITHUB_REPOSITORY:-FireDeveloper/Code-Standards}"    # owner/name for the install snippet; GitHub Actions sets the variable

#- Pick the commit range: previous tag to this one, else the whole history
prev="$(git describe --tags --abbrev=0 "${tag}^" 2>/dev/null || true)"  # previous tag, if there is one
if [ -n "$prev" ]; then                                                # a previous tag exists
    range="${prev}..${tag}"                                            # only what is new
else
    range="$tag"                                                       # first release: everything
fi

#- Write the notes
{
    echo "## ${plugin_name} ${tag}"
    echo ""
    echo "### Install"
    echo ""
    echo "Claude Code:"
    echo '```'
    echo "/plugin marketplace add ${repo}"
    echo "/plugin install ${plugin_name}@${plugin_name}"
    echo '```'
    echo ""
    echo "Codex: add the marketplace, install, then approve the plugin's hooks in /hooks:"
    echo '```'
    echo "codex plugin marketplace add ${repo}"
    echo "codex plugin add ${plugin_name}@${plugin_name}"
    echo '```'
    echo ""
    echo "### Update an already-installed copy"
    echo ""
    echo "Claude Code:"
    echo '```'
    echo "/plugin marketplace update ${plugin_name}"
    echo "/plugin update ${plugin_name}@${plugin_name}"
    echo "/reload-plugins"
    echo '```'
    echo ""
    echo "Codex (the update withdraws the hook approval; give it again in /hooks):"
    echo '```'
    echo "codex plugin marketplace upgrade ${plugin_name}"
    echo "codex plugin add ${plugin_name}@${plugin_name}"
    echo '```'
    echo ""
    echo "### Changes"
    git log --no-merges --pretty="- %s (%h)" "$range" || echo "- Initial release"
} > "$out"

cat "$out"    # echo the notes into the job log
