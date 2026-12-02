# Gradle wrapper provenance

The unmodified Gradle wrapper bootstrap JAR matches the official Gradle 9.3.1
SHA-256 `b3a875ddc1f044746e1b1a55f645584505f4a10438c1afea9f15e92a7c42ec13`.
The JAR declares Apache-2.0 in its manifest; the wrapper script retains its
original copyright and Apache notice. LICENSE is the complete upstream Gradle
9.3.1 license/component-notice file, preserved without editing.

Official provenance:
- https://services.gradle.org/distributions/gradle-9.3.1-wrapper.jar.sha256
- https://raw.githubusercontent.com/gradle/gradle/v9.3.1/LICENSE
- https://gradle.org/release-checksums/

The configuration selects Gradle 9.8.1 and pins its official binary-distribution
ZIP checksum. That distribution and Android build tools are fetched only when
an operator explicitly runs the wrapper, not when Fleet/source is fetched.
No Gradle distribution or Android SDK is redistributed in this repository.
