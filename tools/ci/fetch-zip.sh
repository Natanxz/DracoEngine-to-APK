#!/usr/bin/env bash
# Makes sure the game zip named by ZIP_PATH is in the working tree, ready for the importer.
#
#   ZIP_PATH   games/<name>.zip (letters, digits, dot, underscore, dash)
#   ZIP_REF    optional: the branch that holds the zip. The converter website uploads every game to a
#              branch of its own, so visitors' uploads never count as a push to the main branch.
#              Empty means the zip is already part of the checked-out commit.
#
# Run it from the root of a git checkout (see .github/workflows/build.yml).
set -euo pipefail

ZIP_PATH="${ZIP_PATH:-}"
ZIP_REF="${ZIP_REF:-}"

if [[ ! "$ZIP_PATH" =~ ^games/[A-Za-z0-9._-]+\.zip$ ]] || [[ "$ZIP_PATH" == *..* ]]; then
  echo "::error::zip_path must look like games/MyGame.zip (letters, digits, dot, underscore, dash)."
  exit 1
fi

if [ -n "$ZIP_REF" ]; then
  if [[ ! "$ZIP_REF" =~ ^[A-Za-z0-9._/-]+$ ]] || [[ "$ZIP_REF" == *..* ]] || [[ "$ZIP_REF" == -* ]]; then
    echo "::error::zip_ref is not a valid branch name."
    exit 1
  fi
  if ! git fetch --no-tags --depth=1 origin "+refs/heads/$ZIP_REF:refs/remotes/origin/$ZIP_REF"; then
    echo "::error::Could not fetch the branch '$ZIP_REF' that should hold the game zip. It may have been cleaned up already: upload the game again."
    exit 1
  fi
  if ! git checkout "origin/$ZIP_REF" -- "$ZIP_PATH"; then
    echo "::error::$ZIP_PATH is not on the branch '$ZIP_REF'. It may have been removed after an earlier build: upload the game again."
    exit 1
  fi
fi

if [ ! -f "$ZIP_PATH" ]; then
  echo "::error::$ZIP_PATH does not exist in this repository."
  exit 1
fi
echo "Using $ZIP_PATH ($(du -h "$ZIP_PATH" | cut -f1))"
