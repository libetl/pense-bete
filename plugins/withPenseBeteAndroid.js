/**
 * Expo config plugin: Android release signing, lean ABIs and Google TV (Android TV) support.
 * Native projects are generated (`expo prebuild`), so these tweaks live here, not in android/.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const {
  withAppBuildGradle, withProjectBuildGradle, withGradleProperties, withAndroidManifest, withDangerousMod,
} = require('expo/config-plugins');

/** Signing secrets stay outside the repository. */
const KEYSTORE_PROPS = path.join(os.homedir(), '.pense-bete', 'keystore.properties');

function withReleaseSigning(config) {
  return withAppBuildGradle(config, cfg => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes('penseBeteRelease')) return cfg;
    // Read ~/.pense-bete/keystore.properties at build time; fall back to debug signing if absent
    gradle = gradle.replace(
      /signingConfigs \{\n/,
      `signingConfigs {
        penseBeteRelease {
            def propsFile = new File(System.getProperty("user.home"), ".pense-bete/keystore.properties")
            if (propsFile.exists()) {
                def props = new Properties()
                propsFile.withInputStream { props.load(it) }
                storeFile file(props['storeFile'])
                storePassword props['storePassword']
                keyAlias props['keyAlias']
                keyPassword props['keyPassword']
            }
        }
`,
    );
    gradle = gradle.replace(
      /(release \{[\s\S]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig new File(System.getProperty("user.home"), ".pense-bete/keystore.properties").exists() ? signingConfigs.penseBeteRelease : signingConfigs.debug`,
    );
    cfg.modResults.contents = gradle;
    return cfg;
  });
}

/** Real phones and Google TV devices are ARM: skipping x86 roughly halves the APK. */
function withArmOnly(config) {
  return withGradleProperties(config, cfg => {
    const item = cfg.modResults.find(p => p.type === 'property' && p.key === 'reactNativeArchitectures');
    if (item) item.value = 'armeabi-v7a,arm64-v8a';
    else cfg.modResults.push({ type: 'property', key: 'reactNativeArchitectures', value: 'armeabi-v7a,arm64-v8a' });
    return cfg;
  });
}

/** Google TV: launcher entry, banner, and no touchscreen requirement. */
function withTv(config) {
  config = withAndroidManifest(config, cfg => {
    const manifest = cfg.modResults.manifest;
    manifest['uses-feature'] = manifest['uses-feature'] ?? [];
    for (const name of ['android.software.leanback', 'android.hardware.touchscreen']) {
      if (!manifest['uses-feature'].some(f => f.$['android:name'] === name)) {
        manifest['uses-feature'].push({ $: { 'android:name': name, 'android:required': 'false' } });
      }
    }
    const app = manifest.application[0];
    app.$['android:banner'] = '@drawable/tv_banner';
    const main = app.activity.find(a => a.$['android:name'] === '.MainActivity');
    const launcher = main['intent-filter'].find(f =>
      (f.category ?? []).some(c => c.$['android:name'] === 'android.intent.category.LAUNCHER'));
    if (!launcher.category.some(c => c.$['android:name'] === 'android.intent.category.LEANBACK_LAUNCHER')) {
      launcher.category.push({ $: { 'android:name': 'android.intent.category.LEANBACK_LAUNCHER' } });
    }
    return cfg;
  });
  return withDangerousMod(config, ['android', async cfg => {
    const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/drawable');
    fs.mkdirSync(dir, { recursive: true });
    // 320×180 TV banner: app icon on the brand pink
    fs.writeFileSync(path.join(dir, 'tv_banner.xml'), `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item android:width="320dp" android:height="180dp">
    <shape android:shape="rectangle"><solid android:color="#DB2777"/></shape>
  </item>
  <item android:width="150dp" android:height="150dp" android:gravity="center">
    <bitmap android:src="@mipmap/ic_launcher_foreground" android:gravity="fill"/>
  </item>
</layer-list>
`);
    return cfg;
  }]);
}

/**
 * Optional Maven proxy (e.g. a corporate Artifactory virtual repo proxying google, central, gradle plugins
 * and jitpack), searched before the public repositories. Configured outside the repository, in
 * ~/.gradle/gradle.properties: ARTIFACTORY_URL, ARTIFACTORY_USERNAME, ARTIFACTORY_PASSWORD.
 * Without ARTIFACTORY_URL (e.g. EAS cloud builds) nothing changes and the public repositories are used.
 */
const ARTIFACTORY_REPO = `if (findProperty('ARTIFACTORY_URL')) {
      maven {
        url = findProperty('ARTIFACTORY_URL')
        credentials {
          username = findProperty('ARTIFACTORY_USERNAME')
          password = findProperty('ARTIFACTORY_PASSWORD')
        }
      }
    }
    `;

/**
 * Maven Central redirects React Native's large binaries (react-android, hermes-android: 100+ MB AARs) to
 * repo.reactnative.dev, and some proxies do not follow that cross-host redirect (404).
 * Behind such a proxy, those two groups come from the local Maven repository (~/.m2/repository, filled by hand
 * when the corporate proxy blocks the download) or else straight from repo.reactnative.dev.
 */
const REACT_NATIVE_REPO = `if (findProperty('ARTIFACTORY_URL')) {
      exclusiveContent {
        forRepositories(mavenLocal(), maven { url = 'https://repo.reactnative.dev/maven2' })
        filter {
          includeGroup('com.facebook.react')
          includeGroup('com.facebook.hermes')
        }
      }
    }
    `;

function withArtifactory(config) {
  return withProjectBuildGradle(config, cfg => {
    if (cfg.modResults.contents.includes('ARTIFACTORY_URL')) return cfg;
    // Put Artifactory first in both buildscript and allprojects repositories
    cfg.modResults.contents = cfg.modResults.contents
      .replace(/(repositories \{\s*\n\s*)google\(\)/g, `$1${ARTIFACTORY_REPO}google()`)
      // React Native binaries are only needed by the app and library projects, not by the buildscript
      .replace(/(allprojects \{\s*\n\s*repositories \{\s*\n\s*)/, `$1${REACT_NATIVE_REPO}`);
    return cfg;
  });
}

/** Slow proxies: give the Gradle wrapper 10 minutes instead of 10 seconds to fetch its distribution. */
function withWrapperTimeout(config) {
  return withDangerousMod(config, ['android', async cfg => {
    const file = path.join(cfg.modRequest.platformProjectRoot, 'gradle/wrapper/gradle-wrapper.properties');
    if (fs.existsSync(file)) {
      const props = fs.readFileSync(file, 'utf8').replace(/^networkTimeout=.*$/m, '').trimEnd();
      fs.writeFileSync(file, `${props}\nnetworkTimeout=600000\n`);
    }
    return cfg;
  }]);
}

module.exports = config =>
  withArtifactory(withWrapperTimeout(withTv(withArmOnly(withReleaseSigning(config)))));
module.exports.KEYSTORE_PROPS = KEYSTORE_PROPS;
