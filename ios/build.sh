#!/bin/bash
set -euo pipefail
version=${1:?expected a three-part version}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
out="$PWD/out"
app="$work/Payload/AudioScience.app"
mkdir -p "$app" "$out"
xcrun --sdk iphoneos swiftc -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" \
  -target arm64-apple-ios16.0 -parse-as-library -O ios/AudioScience.swift -o "$app/AudioScience"
python3 - "$app" "$version" "$out" <<'PY'
import plistlib, sys
from pathlib import Path
app, version, out = sys.argv[1:]
def write(path, values):
    with open(path, "wb") as file:
        plistlib.dump(values, file)
write(Path(app) / "Info.plist", dict(
    CFBundleIdentifier="com.myfastools.audio.ios", CFBundleDisplayName="Audio Science",
    CFBundleName="AudioScience", CFBundleExecutable="AudioScience", CFBundlePackageType="APPL",
    CFBundleInfoDictionaryVersion="6.0", CFBundleVersion=version, CFBundleShortVersionString=version,
    MinimumOSVersion="16.0", CFBundleSupportedPlatforms=["iPhoneOS"], UIDeviceFamily=[1, 2],
    LSRequiresIPhoneOS=True, UILaunchScreen={}, NSMicrophoneUsageDescription="Use the microphone for audio analysis."))
identifier = "com.myfastools.audio.webclip"
clip = dict(PayloadType="com.apple.webClip.managed", PayloadIdentifier=identifier + ".clip",
            PayloadUUID="94A422FF-2FCF-43BE-B478-65B6E1776F2B", PayloadVersion=1,
            PayloadDisplayName="Audio Science", Label="Audio Science", URL="https://audio.myfastools.com/",
            FullScreen=True, IsRemovable=True)
write(Path(out) / "AudioScience-iOS.mobileconfig", dict(
    PayloadType="Configuration", PayloadVersion=1, PayloadIdentifier=identifier,
    PayloadUUID="BE2B591C-D9A4-4C33-B0A3-0B8DD155A19C", PayloadDisplayName="Audio Science",
    PayloadDescription="Add the Audio Science web analyzer to your Home Screen.", PayloadContent=[clip]))
PY
plutil -lint "$app/Info.plist" "$out/AudioScience-iOS.mobileconfig"
lipo -verify_arch arm64 "$app/AudioScience"
(cd "$work" && zip -qr "$out/AudioScience-iOS-resign.ipa" Payload)
unzip -tq "$out/AudioScience-iOS-resign.ipa"
