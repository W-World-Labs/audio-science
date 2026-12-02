# Third-party notices and boundaries

Audio Science's W-owned application, source fixtures and generic examples use
MIT, with original source notices retained. That grant does not relicense
third-party packages, engines, native libraries, services or user audio.

## npm packages

package-lock.json fixes 235 package entries. Every exact name/version, archive
integrity and license declaration was checked against official npm metadata;
public mirror URLs were replaced with identical official npm tarball URLs.
docs/dependency-licenses.json records those declarations, metadata URLs and
metadata digests. Versions, integrity values and feature choices are unchanged.
Metadata is not a substitute for upstream full license/notice files when compiled
dependencies are redistributed.

React, React DOM, Scheduler and Three.js/OrbitControls retain MIT. The React Vite
plugin and all TypeScript/build dependencies remain in the lockfile. The local
release script copies the four runtime packages' complete license files from
the explicit locked installation, this notice, root LICENSE and inventory.
Public CI uploads no built pages or npm packages; a future compiled distribution
still requires review of its actual contents.

## Gradle and Android

The official Gradle 9.3.1 wrapper JAR is the only vendored binary bootstrap. Its
exact checksum, original script copyright, Apache-2.0 declaration and complete
upstream license/component notices are retained under android/gradle/wrapper.
It selects checksum-pinned Gradle 9.8.1 only when run explicitly. No Gradle
distribution, Android SDK, APK or signing key is part of the source archive.
The Android app declares no third-party app library dependency; Android tooling,
signing and store requirements remain separate.

## FFmpeg, audio and data

The API invokes separately installed FFmpeg/ffprobe with fixed local-file decode
arguments. It does not install or download an engine. FFmpeg builds, codecs and
their LGPL/GPL or other terms depend on the selected build; project MIT does not
cover them. No FFmpeg/native binary is packaged.

There is no model, model-download path, dataset or prerecorded audio asset.
Tests construct analytical tones, WAV buffers, synthetic FFT frames and browser
media tracks in code; those W-owned fixtures are included. User recordings,
uploads, calibration input and device data are supplied separately under their
own privacy/content rights. The app does not obtain music or training corpora.
