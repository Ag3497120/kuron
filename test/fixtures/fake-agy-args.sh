#!/bin/sh
# Test double for the Antigravity CLI: keeps its arguments in $KURON_ARGS_OUT and prints the canned reply.
printf '%s' "$*" > "$KURON_ARGS_OUT"
cat "$KURON_FAKE_REPLY"
