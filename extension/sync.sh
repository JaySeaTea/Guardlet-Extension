#!/usr/bin/env bash
set -euo pipefail

# Pull latest Guardlet extension rules from GitHub without downloading a new ZIP.
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "This folder is not inside a git repo yet. Follow the GitHub setup commands in README.md."
  exit 1
fi

git pull --ff-only origin main
echo ""
echo "Updated to $(git rev-parse --short HEAD). Open chrome://extensions and click Reload on Guardlet."
