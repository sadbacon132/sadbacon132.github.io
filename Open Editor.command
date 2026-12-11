#!/bin/zsh
# Double-click to open the site editor. Close this Terminal window to stop it.
cd "$(dirname "$0")"
if curl -s -o /dev/null http://localhost:4321/api/state; then
  open http://localhost:4321   # already running
  exit 0
fi
(sleep 1 && open http://localhost:4321) &
python3 tools/server.py
