#!/usr/bin/env bash

input=$(cat)

if printf '%s' "$input" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then

exit 0

fi

npm --prefix backend test --silent 1>&2 || exit 2