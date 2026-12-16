#!/bin/sh
#& Plugin validation - runs in CI and locally, unchanged.
#
# Checks the plugin is installable and does what it says: the manifests and the hook list parse, every script compiles, the tests pass, the generated files are
# current, the worked example is in canonical layout, and the canonical .clang-format loads with the bundled binary.
# With a tag, the tag must equal the version in plugin.json.
#
# Usage: ci/scripts/validate_plugin.sh [tag]    (from the repo root)

set -eu

tag="${1:-}"    # release tag to hold the manifest to; empty outside a release

#- Manifests must be valid JSON
echo "Validating plugin manifests..."                                    # progress line for the job log
node -e "JSON.parse(require('fs').readFileSync('.claude-plugin/plugin.json','utf8'))"       # plugin manifest parses
node -e "JSON.parse(require('fs').readFileSync('.claude-plugin/marketplace.json','utf8'))"  # marketplace listing parses
node -e "JSON.parse(require('fs').readFileSync('hooks/hooks.json','utf8'))"                 # hook list parses

#- Every hook, tool and test must compile
echo "Compiling hooks and tools..."                      # progress line for the job log
for script in hooks/*.js tools/*.js tools/test/*.js; do  # every script, so a new file cannot be forgotten
    node --check "$script"                               # reject a script that does not parse
done

#- The hooks, the lint and the checker must behave
#? The shell expands the pattern: Node 20 and 26 search a folder argument for tests, while Node 22 and 24 run the folder as one test file and fail.
echo "Running the tests..."                     # progress line for the job log
node --test tools/test/*.test.js                # a failing test fails the job

#- Generated files must match the cards they are built from, within their size budgets
echo "Checking generated files..."              # progress line for the job log
node tools/build-role-cards.js --check          # reject a stale or oversized generated file

#- The bundled binaries must ship
test -f bin/win32-x64/clang-format.exe          # Windows binary present
test -f bin/linux-x64/clang-format              # Linux binary present

#? Projects copy this file verbatim, so a release without it turns auto-formatting off.
test -f .clang-format                           # canonical team config present

#- The canonical config must load with the pinned binary
echo "Running the bundled Linux clang-format..."            # progress line for the job log
chmod +x bin/linux-x64/clang-format                         # restore the exec bit lost on some checkouts
./bin/linux-x64/clang-format --version                      # print the pinned version into the job log
./bin/linux-x64/clang-format --style=file --dump-config > /dev/null  # reject a config the binary cannot load

#- The worked example must already be in canonical layout
echo "Checking the worked example..."                                                                                        # progress line for the job log
./bin/linux-x64/clang-format --dry-run --Werror --style=file skills/code-standards/examples/*.h skills/code-standards/examples/*.c  # reject an example the formatter would change

#- With a tag: the tag and plugin.json must agree
if [ -n "$tag" ]; then                                                                      # release runs only
    version="$(node -e "process.stdout.write(require('./.claude-plugin/plugin.json').version)")"  # version in the manifest
    expected="${tag#v}"                                                                     # tag without the leading v
    if [ "$version" != "$expected" ]; then                                                  # tag and manifest disagree
        echo "ERROR: tag '$tag' != plugin.json version '$version'"                          # name both sides
        echo "Bump .claude-plugin/plugin.json to '$expected' (or re-tag) and retry."        # tell the developer the fix
        exit 1                                                                              # reject: a release must carry its own version
    fi
    echo "OK: tag matches plugin.json version $version"                                     # confirm the match in the job log
fi

echo "Validation passed."                       # final status for the job log
