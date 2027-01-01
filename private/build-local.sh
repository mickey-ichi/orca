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

cp "$repo/private/swift-without-swiftpm.sh" "$work/bin/swift"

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
      PATH="$work_real/bin:$work_real/home/.cargo/bin:$work_real/home/pnpm/node_modules/.bin:$node_dir/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
      ORCA_TELEMETRY_DISABLED=1 ORCA_PNPM_GLOBAL_VIRTUAL_STORE=0 CSC_IDENTITY_AUTO_DISCOVERY=false \
      sandbox-exec -f "$work/build.sb" "$@" )
}
step() { echo "\n=== $1 ($(date +%H:%M:%S))"; shift; "$@"; }

step "The sandbox hides the home folder" boxed /bin/sh -c "! ls '$HOME/.ssh' 2>/dev/null && ! cat '$HOME/.zshrc' 2>/dev/null && ! ls '$repo' 2>/dev/null"
step "pnpm" boxed npm install --silent --no-audit --no-fund --prefix "$work_real/home/pnpm" "$(node -p "require('$src/package.json').packageManager.split('+')[0]")"
# Rust stays inside the build folder too. The installer is pinned by checksum; the toolchain is the one Orca pins.
rustup_sha=217d1f3386b158fa54c14e234bf59b060abfb955d511e2603e94ace0467796f8
install_rust() {
  if [[ ! -x "$work/home/.cargo/bin/rustup" ]]; then
    curl --fail --silent --show-error --proto '=https' -o "$work/tmp/rustup-init" https://static.rust-lang.org/rustup/archive/1.29.4/aarch64-apple-darwin/rustup-init
    echo "$rustup_sha  $work/tmp/rustup-init" | shasum -a 256 -c -
    chmod +x "$work/tmp/rustup-init"
    boxed "$work_real/tmp/rustup-init" -y --quiet --no-modify-path --profile minimal --default-toolchain none
  fi
  boxed /bin/sh -c 'cd native && rustup toolchain install --no-self-update && cargo --version'
}
step "Rust" install_rust
step "Cut Orca's servers" boxed node private/cut-orca-servers.mjs
step "Packages" boxed pnpm install --frozen-lockfile
step "Cut addresses inside packages" boxed node private/cut-orca-servers.mjs --packages
step "Phone page packages" boxed pnpm -C mobile install --frozen-lockfile
# macOS scans a new program on its first start; Orca's typecheck gives Bun 2 seconds and would stop the build.
step "First start of Bun" boxed /bin/sh -c 'node_modules/.pnpm/bun@*/node_modules/bun/bin/bun.exe --version'
step "Build" boxed pnpm run build:mac dir --arm64
step "Check the built app" boxed node private/cut-orca-servers.mjs --check out

# No Apple certificate here, so the app gets a local (ad-hoc) signature; without a whole one macOS refuses to open it.
app="$src/dist/mac-arm64/Orca.app"
step "Name and icon" boxed /bin/zsh private/name-the-app.sh "$work_real/src/dist/mac-arm64/Orca.app" private/icon
sign_app() {
  boxed codesign --force --deep --preserve-metadata=identifier,entitlements --sign - "$work_real/src/dist/mac-arm64/Orca.app"
  codesign --verify --deep --strict "$app"
}
step "Sign" sign_app

mkdir -p "$work/app"
rm -f "$work"/app/*.zip(N)
zip="$work/app/Orca-$tag-$(git -C "$src" rev-parse --short=8 HEAD)-arm64.zip"
ditto -c -k --keepParent "$app" "$zip"
( cd "$work/app" && shasum -a 256 *.zip | tee SHA256.txt && ls -lh *.zip )
# Keep only the app: the rest is about 9 GB, and a fresh start each time leaves nothing behind from an older release.
rm -rf "$src" "$work/home" "$work/tmp"
echo "Done: $zip"
