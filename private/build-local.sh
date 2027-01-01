#!/bin/zsh
# Builds the app on this Mac (Apple Silicon, Command Line Tools are enough; no Xcode).
# Orca's build scripts run inside a macOS sandbox with their own empty home folder: they cannot read the
# person's files, keys, Claude logins or other projects, and can write only to the build folder.
#   private/build-local.sh            build the committed version of this branch
set -euo pipefail

repo="${0:A:h:h}"
work="${ORCA_TAILNET_BUILD_DIR:-$HOME/Library/Caches/orca-tailnet-build}"
node_dir="${$(command -v node):A:h:h}"
src="$work/src"

[[ "$(uname -m)" == arm64 ]] || { echo "Apple Silicon only"; exit 1; }
[[ "$(node -p 'process.versions.node.split(".")[0]')" == 24 ]] || { echo "Needs Node 24"; exit 1; }
free_gb=$(( $(df -k "$HOME" | awk 'NR==2 {print $4}') / 1048576 ))
(( free_gb >= 10 )) || { echo "Needs 10 GB free, has $free_gb GB"; exit 1; }

# The same gate as on GitHub: no build without a passed security report for exactly this release.
tag="$(node -p "require('$repo/private/upstream.json').tag")"
commit="$(node -p "require('$repo/private/upstream.json').commit.slice(0, 12)")"
report="$repo/private/security/$tag.md"
grep -q "bản \`$commit\`" "$report" || { echo "$tag has no security report"; exit 1; }
! head -1 "$report" | grep -q 'DỪNG' || { echo "$tag did not pass the security check"; exit 1; }

mkdir -p "$work/home" "$work/tmp" "$work/bin"
rm -rf "$src"
git clone --quiet --depth 1 --branch "$(git -C "$repo" branch --show-current)" "file://$repo" "$src"

# SwiftPM starts a sandbox of its own, which macOS refuses inside this one.
cat > "$work/bin/swift" <<'S'
#!/bin/sh
if [ "$1" = build ]; then shift; exec /usr/bin/swift build --disable-sandbox "$@"; fi
exec /usr/bin/swift "$@"
S
chmod +x "$work/bin/swift"

work_real="${work:A}"
cat > "$work/build.sb" <<S
(version 1)
(allow default)
(deny file-read-data file-write* (subpath "/Users") (subpath "/Volumes"))
(allow file-read-data (literal "/Users") (literal "$HOME") (subpath "$node_dir"))
(allow file-read-data file-write* (subpath "$work_real"))
(deny file-write* (subpath "/Applications") (subpath "/Library") (subpath "/opt") (subpath "/usr/local"))
(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc") (global-name "com.apple.pasteboard.1"))
(deny appleevent-send)
S

boxed() {
  ( cd "$src" && env -i \
      HOME="$work_real/home" TMPDIR="$work_real/tmp" USER=builder LANG=en_US.UTF-8 \
      PATH="$work_real/bin:$work_real/home/pnpm/node_modules/.bin:$node_dir/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
      ORCA_TELEMETRY_DISABLED=1 ORCA_PNPM_GLOBAL_VIRTUAL_STORE=0 CSC_IDENTITY_AUTO_DISCOVERY=false \
      sandbox-exec -f "$work/build.sb" "$@" )
}
step() { echo "\n=== $1 ($(date +%H:%M:%S))"; shift; "$@"; }

step "The sandbox hides the home folder" boxed /bin/sh -c "! ls '$HOME/.ssh' 2>/dev/null && ! cat '$HOME/.zshrc' 2>/dev/null && ! ls '$repo' 2>/dev/null"
step "pnpm" boxed npm install --silent --no-audit --no-fund --prefix "$work_real/home/pnpm" "$(node -p "require('$src/package.json').packageManager.split('+')[0]")"
step "Cut Orca's servers" boxed node private/cut-orca-servers.mjs
step "Packages" boxed pnpm install --frozen-lockfile
step "Phone page packages" boxed pnpm -C mobile install --frozen-lockfile
step "Build" boxed pnpm run build:mac zip --arm64
step "Check the built app" boxed node private/cut-orca-servers.mjs --check out

mkdir -p "$work/app"
mv "$src"/dist/*.zip "$work/app/"
( cd "$work/app" && shasum -a 256 *.zip | tee SHA256.txt && ls -lh *.zip )
echo "Done: $work/app"
