#!/bin/zsh
# Shows the built app as "Workspace" with its own icon. Only what people see changes: the bundle id, the executable,
# the data folder and the `orca` command keep Orca's names, so existing data, permissions and links still match.
#   private/name-the-app.sh <app> <folder with icon.icns>
set -euo pipefail
app="$1"; icons="$2"; plist="$app/Contents/Info.plist"

# macOS shows the localized names; Electron reads the plain CFBundleName ("Orca") to find its helper apps.
for folder in "$app"/Contents/Resources/*.lproj(/); do
  print -r -- '"CFBundleName" = "Workspace"; "CFBundleDisplayName" = "Workspace";' > "$folder/InfoPlist.strings"
done
/usr/libexec/PlistBuddy -c 'Delete :LSHasLocalizedDisplayName' "$plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c 'Add :LSHasLocalizedDisplayName bool true' "$plist"

# The layered icon in Assets.car would win over icon.icns.
/usr/libexec/PlistBuddy -c 'Delete :CFBundleIconName' "$plist"
cp "$icons/icon.icns" "$app/Contents/Resources/icon.icns"

[[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$plist")" == com.stablyai.orca ]]
[[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleName' "$plist")" == Orca ]]
