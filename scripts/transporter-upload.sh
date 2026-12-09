#!/usr/bin/env sh
# Upload an EAS iOS build to App Store Connect with Apple's Transporter, for
# when `eas submit` cannot (its free queue sat for 1.5h on 2026-12-09 with
# EAS reporting no incident). `eas submit` stays the default route.
#
#   scripts/transporter-upload.sh            latest finished production build
#   scripts/transporter-upload.sh <buildId>  that EAS build
#
# It downloads the .ipa to ~/Downloads, checks it is an App Store build of
# this app signed for Grostify, and opens it in Transporter. Pressing
# Deliver is left to the person signed in there. Never run it for a build
# that `eas submit` has also sent: Apple rejects the second upload of a
# build number. Needs Transporter (Mac App Store) and `eas login`.
set -e
cd "$(git rev-parse --show-toplevel)"

id="$1"
if [ -z "$id" ]; then
  id=$(npx eas-cli build:list --platform ios --profile production --status finished \
    --limit 1 --json --non-interactive 2>/dev/null | node -e '
      let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{process.stdout.write(JSON.parse(s)[0].id)})')
fi

json=$(npx eas-cli build:view "$id" --json 2>/dev/null)
url=$(printf '%s' "$json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{process.stdout.write(JSON.parse(s).artifacts.buildUrl)})')
ver=$(printf '%s' "$json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);process.stdout.write(j.appVersion+"-"+j.appBuildVersion)})')

ipa="$HOME/Downloads/SoundShaper-$ver.ipa"
echo "Downloading EAS build $id ($ver) → $ipa"
curl -fsSL -o "$ipa" "$url"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unzip -q "$ipa" 'Payload/*.app/Info.plist' 'Payload/*.app/embedded.mobileprovision' -d "$tmp"
app=$(ls -d "$tmp"/Payload/*.app)
bundle=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
security cms -D -i "$app/embedded.mobileprovision" > "$tmp/profile.plist" 2>/dev/null
team=$(/usr/libexec/PlistBuddy -c 'Print :TeamIdentifier:0' "$tmp/profile.plist")

[ "$bundle" = "com.juanevillam.soundshaper" ] || { echo "✖ bundle is $bundle"; exit 1; }
[ "$team" = "PHLR7X3FGN" ] || { echo "✖ signed for team $team, not Grostify"; exit 1; }
if /usr/libexec/PlistBuddy -c 'Print :ProvisionedDevices' "$tmp/profile.plist" >/dev/null 2>&1; then
  echo "✖ ad-hoc/development build (it lists devices); App Store Connect needs a production build"; exit 1
fi
echo "✔ $bundle $ver, App Store profile, team $team"

open -a Transporter "$ipa"
echo "Opened in Transporter: sign in with the Grostify team account and press Deliver."
echo "It reaches TestFlight after Apple's processing (usually 10–30 min)."
