const { withDangerousMod, withGradleProperties, withPodfile } = require('expo/config-plugins');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

/**
 * llama.rn build settings. No model ships in the app (D-179): the user imports a GGUF
 * file in Settings › AI on this phone (D-178).
 *
 * Keeps llama.rn's JNI classes when R8 is on, since `prebuild --clean` rewrites proguard-rules.pro.
 *
 * llama.rn is built from source (D-173): its prebuilt libraries write prompt token ids to logcat,
 * which `patches/llama.rn+*.patch` removes. Only the CPU variants a phone can pick are built; the
 * Hexagon and OpenCL variant is left out (`enableOpenCLAndHexagon: false`).
 *
 * iOS is built from source too, so the same patch applies there instead of the prebuilt framework.
 */
const PROGUARD_RULE = '-keep class com.rnllama.** { *; }';

/** Baseline, plain ARMv8, ARMv8.2 with dot product (Snapdragon 865 and most phones since 2019), and with i8mm. */
const RNLLAMA_VARIANTS = 'rnllama,rnllama_v8,rnllama_v8_2_dotprod,rnllama_v8_2_dotprod_i8mm,rnllama_x86_64';

const PODFILE_LINE = "ENV['RNLLAMA_BUILD_FROM_SOURCE'] = '1'";

function setGradleProperty(properties, key, value) {
  const existing = properties.find((item) => item.type === 'property' && item.key === key);
  if (existing) existing.value = value;
  else properties.push({ type: 'property', key, value });
}

module.exports = function withLlamaRn(config) {
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const androidRoot = modConfig.modRequest.platformProjectRoot;
      const proguard = path.join(androidRoot, 'app', 'proguard-rules.pro');
      const current = fs.existsSync(proguard) ? await fsp.readFile(proguard, 'utf8') : '';
      if (!current.includes(PROGUARD_RULE)) {
        await fsp.writeFile(proguard, `${current.trimEnd()}\n\n# llama.rn (plugins/with-llama-rn.js)\n${PROGUARD_RULE}\n`);
      }
      return modConfig;
    },
  ]);

  config = withPodfile(config, (modConfig) => {
    const podfile = modConfig.modResults;
    if (!podfile.contents.includes(PODFILE_LINE)) {
      podfile.contents = `# llama.rn (plugins/with-llama-rn.js)\n${PODFILE_LINE}\n${podfile.contents}`;
    }
    return modConfig;
  });

  return withGradleProperties(config, (modConfig) => {
    setGradleProperty(modConfig.modResults, 'rnllamaBuildFromSource', 'true');
    setGradleProperty(modConfig.modResults, 'rnllamaVariants', RNLLAMA_VARIANTS);
    return modConfig;
  });
};
