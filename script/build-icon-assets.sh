# Usage: build-icon-assets.sh [--only=prod|dev] [--no-car] [--debug-dir=<dir>]
#
# Regenerates the application icon assets under app/static/logos (the .icns,
# the Icon Composer packages and Assets.car) and app/static/common/logo.png
# from the hand-written sources docs/pro-max/ICON.svg and ICON-dev.svg.
#
# All of the work, including running actool (which needs Xcode 26 or newer;
# the command line tools alone are not enough), is done by the Node script
# below. See its header for the details and for why the .icns it ships is
# built with iconutil rather than taken from actool's output.

# exit immediately if a command exits with a non-zero status.
set -e

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

exec node "$DIR/pro-max/make-icons.mjs" "$@"
