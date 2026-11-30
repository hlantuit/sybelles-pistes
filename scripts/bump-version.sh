#!/bin/sh
# Stamp a new version on the page's CSS, JS and data URLs so browsers load the new code and data right away.
cd "$(dirname "$0")/.." && V=$(date -u +%Y%m%d%H%M) && sed -i -E "s/\?v=[0-9A-Za-z-]+/?v=$V/g; s/(name=\"data-version\" content=\")[0-9]+/\1$V/" index.html && echo "version $V"
