#!/usr/bin/env bash

input=$(cat)

if printf '%s' "$input" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then

exit 0

fi

npm --prefix "$CLAUDE_PROJECT_DIR/backend" test --silent 1>&2 || exit 2