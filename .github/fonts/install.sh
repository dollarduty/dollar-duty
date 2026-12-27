#!/bin/sh
# Inter on a Linux runner, as every page's font (fonts.conf).
set -eu
sudo=$(command -v sudo || true)
$sudo apt-get update -qq
$sudo apt-get install -y -qq fonts-inter
$sudo cp "$(dirname "$0")/fonts.conf" /etc/fonts/local.conf
fc-cache -f
fc-match system-ui | grep -q Inter
