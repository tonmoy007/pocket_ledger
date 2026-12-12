const { withAppBuildGradle, withDangerousMod, withGradleProperties } = require('expo/config-plugins');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

/**
 * Puts the bundled local model (docs/models.md, D-166) into the Android APK as an uncompressed
 * asset under `assets/models/`. The file itself lives in the git-ignored `models/` folder and is
 * fetched and checked by `scripts/fetch-model.sh`. Without it the build still works: the app then
 * says the model is not in this build and every helper keeps its rules path (invariant 8).
 *
 * Also keeps llama.rn's JNI classes when R8 is on, since `prebuild --clean` rewrites proguard-rules.pro.
 *
 * llama.rn is built from source (D-173): its prebuilt libraries write prompt token ids to logcat,
 * which `patches/llama.rn+*.patch` removes. Only the CPU variants a phone can pick are built; the
 * Hexagon and OpenCL variant is left out (`enableOpenCLAndHexagon: false`).
 */
const PROGUARD_RULE = '-keep class com.rnllama.** { *; }';

/** Baseline, plain ARMv8, ARMv8.2 with dot product (Snapdragon 865 and most phones since 2019), and with i8mm. */
const RNLLAMA_VARIANTS = 'rnllama,rnllama_v8,rnllama_v8_2_dotprod,rnllama_v8_2_dotprod_i8mm,rnllama_x86_64';

function setGradleProperty(properties, key, value) {
  const existing = properties.find((item) => item.type === 'property' && item.key === key);
  if (existing) existing.value = value;
  else properties.push({ type: 'property', key, value });
}

module.exports = function withBundledModel(config, options = {}) {
  const file = options.file;
  if (typeof file !== 'string' || !/^[A-Za-z0-9._-]+\.gguf$/.test(file)) {
    throw new Error('with-bundled-model: "file" must be a .gguf file name');
  }

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const androidRoot = modConfig.modRequest.platformProjectRoot;
      const source = path.join(projectRoot, 'models', file);
      const assetsDir = path.join(androidRoot, 'app', 'src', 'main', 'assets', 'models');
      if (fs.existsSync(source)) {
        await fsp.mkdir(assetsDir, { recursive: true });
        await fsp.copyFile(source, path.join(assetsDir, file));
      } else {
        console.warn(`with-bundled-model: models/${file} not found; building without the local model (run scripts/fetch-model.sh).`);
      }
      const proguard = path.join(androidRoot, 'app', 'proguard-rules.pro');
      const current = fs.existsSync(proguard) ? await fsp.readFile(proguard, 'utf8') : '';
      if (!current.includes(PROGUARD_RULE)) {
        await fsp.writeFile(proguard, `${current.trimEnd()}\n\n# llama.rn (plugins/with-bundled-model.js)\n${PROGUARD_RULE}\n`);
      }
      return modConfig;
    },
  ]);

  config = withGradleProperties(config, (modConfig) => {
    setGradleProperty(modConfig.modResults, 'rnllamaBuildFromSource', 'true');
    setGradleProperty(modConfig.modResults, 'rnllamaVariants', RNLLAMA_VARIANTS);
    return modConfig;
  });

  return withAppBuildGradle(config, (modConfig) => {
    const marker = '// with-bundled-model: keep .gguf uncompressed';
    if (!modConfig.modResults.contents.includes(marker)) {
      modConfig.modResults.contents = modConfig.modResults.contents.replace(
        /\nandroid\s*\{/,
        `\nandroid {\n    ${marker}\n    androidResources {\n        noCompress += ['gguf']\n    }`,
      );
    }
    return modConfig;
  });
};
