#!/bin/zsh
# Stands in for `swift` during a local build. `swift build` needs SwiftPM, which can be broken in the Command
# Line Tools; Orca's only Swift package is plain Swift (one library, one program), so swiftc builds it directly.
set -euo pipefail
[[ "${1:-}" == build ]] || exec /usr/bin/swift "$@"
shift
package="" triple=""
while (( $# )); do
  case "$1" in
    --package-path) package="$2"; shift 2 ;;
    --triple) triple="$2"; shift 2 ;;
    -c|--build-system) shift 2 ;;
    *) echo "swift-without-swiftpm: unknown option $1" >&2; exit 1 ;;
  esac
done
core=OrcaComputerUseMacOSCore
# Refuse a package that has grown past what this can build, rather than build it wrong.
[[ "$(ls "$package/Sources" | sort | tr '\n' ' ')" == "OrcaComputerUseMacOS $core " ]] || { echo "The Swift package has new targets" >&2; exit 1; }
! grep -qE '\.package\(|resources:|swiftSettings|linkerSettings|cSettings' "$package/Package.swift" || { echo "The Swift package has new settings" >&2; exit 1; }
[[ -z "$(find "$package/Sources" -type f ! -name '*.swift')" ]] || { echo "The Swift package has files that are not Swift" >&2; exit 1; }
minimum="$(sed -nE 's/.*\.macOS\("([0-9.]+)"\).*/\1/p' "$package/Package.swift")"
mode="$(sed -nE 's/.*swift-tools-version: ([0-9]+).*/\1/p' "$package/Package.swift")"

out="$package/.build/$triple/release"
mkdir -p "$out"
flags=(-target "$triple$minimum" -swift-version "$mode" -O -whole-module-optimization)
swiftc $flags -parse-as-library -emit-library -static -emit-module -module-name "$core" \
  -emit-module-path "$out/$core.swiftmodule" -o "$out/lib$core.a" "$package/Sources/$core"/**/*.swift
entry=()
[[ -n "$(find "$package/Sources/OrcaComputerUseMacOS" -name main.swift)" ]] || entry=(-parse-as-library)
swiftc $flags $entry -module-name OrcaComputerUseMacOS -I "$out" -L "$out" "-l$core" \
  -o "$out/orca-computer-use-macos" "$package/Sources/OrcaComputerUseMacOS"/**/*.swift
