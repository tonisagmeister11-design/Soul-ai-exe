'use strict';
// Open-weight models Soul can run on this PC. Every file is pinned to a repository revision and a SHA-256,
// so a download is either exactly this file or it is rejected. No account, no key, no cloud.
const HF = 'https://huggingface.co';
const GB = 1e9;
// Settings the makers recommend. effort: which level of thinking the model's own template gets for Soul's settings. The templates refuse levels they do not know.
const QWEN4 = { temperature: 1, top_p: 0.95, top_k: 20, min_p: 0 }, QWEN4_EFFORT = { short: 'low', normal: 'high', deep: 'high', max: 'xhigh' };
// score: points of the unshrunk original at full thinking on the Artificial Analysis Intelligence Index 5.1 (1 January 2027). Left out where there is no measurement.
// role table: a lookup table that stays on the SSD and is read row by row, so it needs no memory. visionVram: below this the picture part runs on the processor.

// Models without refusals. Their makers release them for adults only, so the window asks before the first download.
const HERETIC = 'Diesem Modell wurden fast alle Verweigerungen entfernt. Die Ersteller geben es nur für Erwachsene frei. Es kann Falsches, Anstößiges oder Gefährliches schreiben, prüfe Heikles selbst. Was du damit machst, verantwortest du. Deine Freigaben und der Not-Aus gelten genauso, und Soul wählt es nie von allein.';

// Soul Ultra exists twice, as it is and as Heretic (of: its plain twin). Both look at pictures with the same file, which is only loaded once.
const GLIMMER_HOME = { repo: 'ISTA-DASLab/Muse-Glimmer-1.5-30B-GSQ-RCO-GGUF', rev: '910b6e20c9764098ef08b708df2e2be98a3c8394' };
const GLIMMER = { temperature: 1, top_p: 0.95, top_k: 64, min_p: 0 }, GLIMMER_EFFORT = { off: 'low', short: 'low', normal: 'medium', deep: 'high', max: 'xhigh' };
const GLIMMER_EYES = { path: 'mmproj-Muse-Glimmer-1.5-30B-Q8_0.gguf', size: 2055298080, sha256: '8934867026bc5c3a34ae42a2fc56b122c30c4e3e8c6724c3ec5ab598371dc107', role: 'vision', ...GLIMMER_HOME };

const BASES = [
  {
    id: 'soul-mini', name: 'Soul Mini', engine: 'Qwen3.5 2B', license: 'Apache-2.0', nativeCtx: 262144, vision: true,
    note: 'Läuft fast überall. Gut für Fragen. Beim Bedienen von Programmen und beim Programmieren verläuft es sich oft, dafür besser ab Soul Basis.',
    repo: 'unsloth/Qwen3.5-2B-GGUF', rev: 'f6d5376be1edb4d416d56da11e5397a961aca8ae', needRam: 5, stars: 1,
    files: [
      { path: 'Qwen3.5-2B-UD-Q4_K_XL.gguf', size: 1339752704, sha256: '0af96165ea615bea39a04118d63f0b6d35908aea850ee4a51aa6151d851b8b35', role: 'model' },
      { path: 'mmproj-F16.gguf', size: 668227264, sha256: '7035e9cb8d7c6a9681d07eef9a364783e86ea4cd73faab2eabb4f43a101830c7', role: 'vision' },
    ],
  },
  {
    id: 'soul-basis', name: 'Soul Basis', engine: 'Qwen3.5 4B', license: 'Apache-2.0', nativeCtx: 262144, vision: true,
    note: 'Für PCs mit 8 bis 16 GB RAM ohne starke Grafikkarte.',
    repo: 'unsloth/Qwen3.5-4B-GGUF', rev: 'e87f176479d0855a907a41277aca2f8ee7a09523', needRam: 7, stars: 1,
    files: [
      { path: 'Qwen3.5-4B-UD-Q4_K_XL.gguf', size: 2912109728, sha256: 'b252c5610a42ca82d20fe2a12813e9d069eed89292907e26c783eeb0bc961bc7', role: 'model' },
      { path: 'mmproj-F16.gguf', size: 672423616, sha256: 'cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864', role: 'vision' },
    ],
  },
  {
    id: 'soul-plus', name: 'Soul Plus', engine: 'Qwen3.5 9B', license: 'Apache-2.0', nativeCtx: 262144, vision: true,
    note: 'Deutlich klüger. Ideal ab 8 GB Grafikspeicher oder 16 GB RAM.',
    repo: 'unsloth/Qwen3.5-9B-GGUF', rev: '3885219b6810b007914f3a7950a8d1b469d598a5', needRam: 11, stars: 2,
    files: [
      { path: 'Qwen3.5-9B-UD-Q4_K_XL.gguf', size: 5966095584, sha256: '6f5d30666c2d8ae16a306e616d95341dcf3cc46810df84d7e6f5a7d1e4c1b293', role: 'model' },
      { path: 'mmproj-F16.gguf', size: 918166080, sha256: 'f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f', role: 'vision' },
    ],
  },
  {
    id: 'soul-ultra', old: true, name: 'Soul Pro (erste Fassung, 3 Bit)', engine: 'Qwen4 35B-A3B (3 Bit)', license: 'Apache-2.0', nativeCtx: 1000000, vision: true,
    note: 'Frühere Fassung von Soul Pro. Funktioniert weiter, das neue Soul Pro braucht weniger Speicher.', sampling: QWEN4, effort: QWEN4_EFFORT,
    repo: 'unsloth/Qwen4-35B-A3B-GGUF', rev: 'e1bd2361e113c6445bcacb4f1f9c8b99e46a2dda', needRam: 21, stars: 3,
    files: [
      { path: 'UD-Q3_K_XL/Qwen4-35B-A3B-UD-Q3_K_XL-00001-of-00002.gguf', size: 19360743520, sha256: '00a6fed8ad4548162940ba7e112ab9150f416fd452da5b78394bfc043aa9b5be', role: 'model' },
      { path: 'UD-Q3_K_XL/Qwen4-35B-A3B-UD-Q3_K_XL-00002-of-00002.gguf', size: 11520258240, sha256: '419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4', role: 'part' },
      { path: 'mmproj-F16.gguf', size: 899283200, sha256: '3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6', role: 'vision' },
    ],
  },
  {
    id: 'soul-max', old: true, name: 'Soul Pro (erste Fassung, 4 Bit)', engine: 'Qwen4 35B-A3B (4 Bit)', license: 'Apache-2.0', nativeCtx: 1000000, vision: true,
    note: 'Frühere Fassung von Soul Pro. Funktioniert weiter, das neue Soul Pro braucht weniger Speicher.', sampling: QWEN4, effort: QWEN4_EFFORT,
    repo: 'unsloth/Qwen4-35B-A3B-GGUF', rev: 'e1bd2361e113c6445bcacb4f1f9c8b99e46a2dda', needRam: 29, stars: 3,
    files: [
      { path: 'UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf', size: 25096552544, sha256: 'a890a0e126b81d9718d67d35f848c6e92d63d25e34984d4d2d663cedb40fd9ce', role: 'model' },
      { path: 'UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf', size: 11520258240, sha256: '419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4', role: 'part' },
      { path: 'mmproj-F16.gguf', size: 899283200, sha256: '3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6', role: 'vision' },
    ],
  },
  {
    id: 'soul-pro', name: 'Soul Pro', engine: 'Qwen4 35B-A3B (3 Bit)', license: 'Apache-2.0', nativeCtx: 1000000, vision: true, score: 24,
    note: 'Viel klüger als Plus und trotzdem flott. Ab 24 GB RAM, oder 16 GB RAM mit 8 GB Grafikspeicher. Braucht eine SSD.',
    repo: 'ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF', rev: '5b8788d17dd22efd7ba0b78c05ac2d02ce35a121', needRam: 19, stars: 3, sampling: QWEN4, effort: QWEN4_EFFORT,
    files: [
      { path: 'Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf', size: 15537914144, sha256: '6c9edd5ee7913f23bb57160408b0f9c7acf9d92354b84dcaba7bdbc0a0e5b033', role: 'model' },
      { path: 'ngram/Qwen4-35B-A3B-ngram-Q8_0.gguf', size: 21760487616, sha256: '537fac733dd303202d4d13e517fd27eb0726b4e6452a45ae6540fa5db067ba0e', role: 'table' },
      { path: 'mmproj-Qwen4-35B-A3B-BF16.gguf', size: 902822048, sha256: '93d26db1c905ea7fe0635cd85ff7622c477b94dc5d6fbe3f9926a14ad123d69a', role: 'vision' },
    ],
  },
  {
    id: 'soul-ultra-2', name: 'Soul Ultra', engine: 'Muse Glimmer 1.5 30B (3 Bit)', license: 'Apache-2.0', nativeCtx: 1048576, vision: true, score: 31,
    note: 'Das klügste Gehirn für einen guten Gaming-PC. Braucht eine Grafikkarte mit 12 GB Speicher, ohne sie ist es sehr langsam.',
    ...GLIMMER_HOME, needRam: 24, needVram: 11, gpuGB: 9.94, kvKB: 13.4, visionVram: 15, alwaysThinks: true, stars: 4,
    sampling: GLIMMER, effort: GLIMMER_EFFORT,
    files: [
      { path: 'Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_XXS.gguf', size: 12627774976, sha256: '744d7b43e7b256047920671588dc3e6ad6fb23b99f5cc68e512cfc856c620762', role: 'model' },
      { ...GLIMMER_EYES },
    ],
  },
  {
    id: 'soul-max-2', name: 'Soul Max', engine: 'DeepSeek V4.1 Flash (1,5 Bit)', license: 'MIT', nativeCtx: 1048576, vision: true, score: 39,
    note: 'Sehr klug und gerade noch zu Hause machbar. Nur für Workstations mit 128 GB RAM und 215 GB Platz auf einer schnellen SSD. Noch auf keinem solchen PC mit Soul getestet.',
    repo: 'ISTA-DASLab/DeepSeek-V4.1-Flash-1214-GSQ-RCO-GGUF', rev: '02631ea947c2548e52b520d72a8fe63d43804bf5', needRam: 118, visionVram: 15, stars: 5,
    sampling: { temperature: 1, top_p: 1, top_k: 0, min_p: 0 }, effort: { short: 'low', normal: 'low', deep: 'high', max: 'max' },
    files: [
      { path: 'DeepSeek-V4.1-Flash-1214-GSQ-RCO-IQ1_S-00001-of-00005.gguf', size: 5779749, sha256: 'ff517301221edbf118db71da53ac416d99e2b0de1222eab9d75d633e1b44e3f2', role: 'model' },
      { path: 'DeepSeek-V4.1-Flash-1214-GSQ-RCO-IQ1_S-00002-of-00005.gguf', size: 20674880256, sha256: '57b587cdfea6fcb396cd8935a9accc7d696a062d7cf8c90e1861d28b364a806e', role: 'part' },
      { path: 'DeepSeek-V4.1-Flash-1214-GSQ-RCO-IQ1_S-00003-of-00005.gguf', size: 19119145088, sha256: '5579211f9f7efe8cbdeac62a7ddf322b614a2600f0dffb8a740be216036e30fe', role: 'part' },
      { path: 'DeepSeek-V4.1-Flash-1214-GSQ-RCO-IQ1_S-00004-of-00005.gguf', size: 39443632000, sha256: '888a290b3c3462187c3bd5ea44bc19c90c54f9e8decd8ebe8dad27ce1ec2e564', role: 'part' },
      { path: 'DeepSeek-V4.1-Flash-1214-GSQ-RCO-IQ1_S-00005-of-00005.gguf', size: 24596993728, sha256: 'd7b32ac2e780d6fe4ccd9785c41d380df6c7b003d7d737f4f72c301152a15db8', role: 'part' },
      { path: 'DeepSeek-V4.1-Flash-1214-Engram-IQ4_NL.gguf', size: 110595290720, sha256: 'ddac0174e07f396ddf1933e651b6e595681cadee1bb8719179ccae79fd3c214a', role: 'table' },
      { path: 'mmproj-DeepSeek-V4.1-Flash-1214-Q8_0.gguf', size: 518043616, sha256: '56150486a6f469ffc780d11fe75a2f6b506e632889c1b46176823ba7bcf3091d', role: 'vision' },
    ],
  },
  {
    id: 'soul-plus-ultra', name: 'Soul Plus Ultra', engine: 'Kimi K3.1 Pro (2,8 Billionen Parameter, 1,7 Bit)', license: 'Kimi K3.1-Pro License', nativeCtx: 1048576, vision: true, score: 43,
    note: 'Das derzeit stärkste Modell, das man herunterladen kann. Nur für Server und extreme Workstations: zusammen 640 GB Arbeits- und Grafikspeicher, 600 GB Platz. Noch auf keinem solchen PC mit Soul getestet.',
    repo: 'KarLexAI/Kimi-K3.1-Pro-GGUF', rev: '0f362b9a0f7072f21571972189142a9ad219811b', needRam: 640, visionVram: 15, stars: 5, kwargs: (thinking, effort) => (thinking ? { thinking, thinking_effort: effort } : { thinking }),
    sampling: { temperature: 1, top_p: 0.95, top_k: 0, min_p: 0 }, effort: { short: 'low', normal: 'low', deep: 'high', max: 'max' },
    files: [
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00001-of-00014.gguf', size: 44784790784, sha256: '8fd58bbea98fd024bea81a95ebd8e78c04c8273ce912a025022e52e56b68485a', role: 'model' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00002-of-00014.gguf', size: 44777866880, sha256: '11b5dac76441af0445ddb1ac60d5c03999b12baa6050ca5f0799da621d781854', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00003-of-00014.gguf', size: 43544741536, sha256: 'e255a8364afc91964e290c331deaabf5e919c4fd01cf1a5065b3b65af8912a5c', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00004-of-00014.gguf', size: 44315445024, sha256: '5ea545127cf6680a4d3946062bb87be627349b419bde1069a7cfc59d2538b474', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00005-of-00014.gguf', size: 44315445024, sha256: 'c45a36e4908aef9b5bb35381e53e6ba29226b5006ab8fd316d542e5d1c3639e4', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00006-of-00014.gguf', size: 44315445024, sha256: 'fd473fa6e6ac6d28750b21a2338207a01f613c2f0738ed03e46d91cdf25e88e4', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00007-of-00014.gguf', size: 44315445024, sha256: 'e3d72fb1a93caab910af70fd4cda0755fcad7041109ce9eb12423ce106dfdd53', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00008-of-00014.gguf', size: 44315445024, sha256: 'b7db5a8eff0f7441fd9ad62ca226a9e3275488fe9e5894e2067cffccf3e3b8b8', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00009-of-00014.gguf', size: 44315445024, sha256: 'b39cbab4534c5a2a3948b9ba4ae655c1b68da55159670672f659147fa5822ffd', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00010-of-00014.gguf', size: 44315445024, sha256: '3ab8bc88300b564e07f6306a81aa5cefc1d897d602613d3e71c0c49fd1e003b5', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00011-of-00014.gguf', size: 44315445024, sha256: '7ff2b72b339a4acd756a8b35d2bb5f041e3a4d259a2fe667f8647aa72741d7e9', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00012-of-00014.gguf', size: 44315445024, sha256: 'ef4eedf84ae8f35fe2af853d75e016f574137978bca2d44fef4c12c3fbc1c904', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00013-of-00014.gguf', size: 44970175904, sha256: '9a207a35e394a91aecd9fe15414d42ab182d7362f214e84f5a19c474415ca69f', role: 'part' },
      { path: 'KLX-IQ1_S/Kimi-K3.1-Pro-KLX-IQ1_S-00014-of-00014.gguf', size: 15760763008, sha256: '68ad7848285504418db40db55328e6a6d73de930d68bf8059afc81f9d9b5149b', role: 'part' },
      { path: 'mmproj-F16.gguf', size: 903244576, sha256: '909aa4d5ada495a6c85ed16f16f8f557b7221322542f8522f38b242909df1f01', role: 'vision' },
    ],
  },
  {
    id: 'soul-heretic-mini', special: true, name: 'Soul Heretic Mini', engine: 'Qwen3.5 4B Heretic', license: 'Apache-2.0', nativeCtx: 262144, vision: true,
    note: 'Ungefiltert, für Laptops: läuft ab 8 GB RAM auch ohne Grafikkarte. Nur ab 18.', warn: HERETIC,
    repo: 'darrellbest/Qwen3.5-4B-Heretic-GGUF', rev: 'ef1937006c2385300da935de7dceeba29bb44e48', needRam: 7, stars: 1,
    files: [
      { path: 'Qwen3.5-4B-Heretic-Q4_K_M.gguf', size: 2783446400, sha256: '7d849ff9c42c861fdca5e212afe6b6433cab6a444b912bd8b698da6541a9bca9', role: 'model' },
      { path: 'Qwen3.5-4B-Heretic-mmproj-F16.gguf', size: 672423040, sha256: '5ea2e2f67a4dd7e9a1d3f5a1bf6a9b33322bb297291642a0ea4b88bc8d190b9f', role: 'vision' },
    ],
  },
  {
    id: 'soul-heretic-plus', special: true, name: 'Soul Heretic Plus', engine: 'Qwen3.5 9B Heretic', license: 'Apache-2.0', nativeCtx: 262144, vision: true,
    note: 'Ungefiltert, für Laptops und PCs mit etwas Grafik: gut ab 8 GB Grafikspeicher, langsamer auch mit 16 GB RAM allein. Nur ab 18.', warn: HERETIC,
    repo: 'llmfan46/Qwen3.5-9B-Ultra-Uncensored-Heretic-GGUF', rev: '521498ff5b8f128617a32ba0fe7e40f4cda9fc97', needRam: 11, stars: 2,
    files: [
      { path: 'Qwen3.5-9B-Ultra-Uncensored-Heretic-Q4_K_M.gguf', size: 5527953952, sha256: '8d463c63e2c8759ad263cba59f1fa7a0be9a7cacb59b0fd0a787b7daa31597ad', role: 'model' },
      { path: 'Qwen3.5-9B-mmproj-BF16.gguf', size: 921704896, sha256: 'd89c4bc142d02ed64aeed5c0a358bdead9109f21f4ada03a6b2df17a1aa94d9e', role: 'vision' },
    ],
  },
  {
    id: 'soul-ultra-heretic', special: true, of: 'soul-ultra-2', name: 'Soul Ultra Heretic', engine: 'Muse Glimmer 1.5 30B Heretic (3 Bit)', license: 'Apache-2.0', nativeCtx: 1048576, vision: true,
    note: 'Dasselbe Modell wie Soul Ultra, nur ungefiltert. Braucht eine Grafikkarte mit 12 GB Speicher, ohne sie ist es sehr langsam. Nur ab 18.', warn: HERETIC,
    repo: 'OS-Software/Muse-Glimmer-1.5-30B-Uncensored-Heretic-GGUF', rev: 'cc28c1851d8b9e28f606af13fcb6f069931a8760', needRam: 24, needVram: 11, gpuGB: 9.94, kvKB: 13.4, visionVram: 15, alwaysThinks: true, stars: 4,
    sampling: GLIMMER, effort: GLIMMER_EFFORT,
    files: [
      { path: 'Muse-Glimmer-1.5-30B-Uncensored-Heretic-RCO-IQ3_XXS.gguf', size: 12627789120, sha256: '4360c687d36c7c8d60d22a905ea6af593ebfd3facbb8ecce9e7daa01f682efdc', role: 'model' },
      { ...GLIMMER_EYES },
    ],
  },
];

function get(id) { return BASES.find((b) => b.id === id) || null; }
function totalBytes(b) { return b.files.reduce((n, f) => n + f.size, 0); }
function fileUrl(b, f) { return `${HF}/${f.repo || b.repo}/resolve/${f.rev || b.rev}/${f.path.split('/').map(encodeURIComponent).join('/')}`; }

/**
 * Pick the strongest base this machine can run at a usable speed.
 * hw: { ramGB, vramGB } – vramGB counts dedicated GPU memory only (0 without a real GPU).
 */
function recommend(hw) {
  const ram = hw.ramGB || 0, vram = hw.vramGB || 0;
  if (ram + vram >= 680 && vram >= 23) return 'soul-plus-ultra';
  if (ram >= 120 && vram >= 11) return 'soul-max-2';
  if (ram >= 15 && vram >= 11) return 'soul-ultra-2';
  if (ram >= 15 && fits(get('soul-pro'), hw)) return 'soul-pro';
  if (vram >= 7 || (ram >= 15 && vram >= 5)) return 'soul-plus';
  if (ram >= 7.2) return 'soul-basis';
  return 'soul-mini';
}
function fits(b, hw) {
  const ram = hw.ramGB || 0, vram = hw.vramGB || 0;
  if (b.needVram && vram >= b.needVram && ram >= 15) return true;
  return ram + 0.6 >= b.needRam || ram + vram * 0.8 >= b.needRam + 2;
}
/** It would run, but without enough graphics memory only at about a word per second. */
function slow(b, hw) { return !!b.needVram && (hw.vramGB || 0) < b.needVram; }
/** Brains offered on this PC. special: never chosen by Soul itself, only by the user. Earlier ones only show up for those who still have them. */
function offered(installed = () => false) { return BASES.filter((b) => !b.old || installed(b.id)); }

/** The other version of a brain that exists plain and as Heretic: Soul Ultra <-> Soul Ultra Heretic. */
function twin(id) { const b = get(id); return b ? BASES.find((x) => x.of === id || x.id === b.of) || null : null; }

/** "nimm das stärkste", "Soul Plus", "qwen 9b" -> base id */
function resolve(query, hw, installed = () => false) {
  const q = String(query || '').toLowerCase().trim().replace(/ultra[ -]*plus/, 'plus ultra');
  if (!q) return null;
  const list = offered(), family = /heretic/.test(q), same = list.filter((b) => !!b.special === family), ok = same.filter((b) => !hw || (fits(b, hw) && !slow(b, hw)));
  const direct = list.find((b) => b.name.toLowerCase() === q) || BASES.find((b) => b.id === q); if (direct) return direct.id;
  const has = (b) => new RegExp('(^|\\W)' + b.name.replace(/soul|heretic/gi, '').trim().toLowerCase() + '($|\\W)').test(q), word = same.filter(has).sort((a, b) => b.name.length - a.name.length)[0]; if (word) return word.id;
  const size = /(\d+)\s*b\b/.exec(q), hit = size && same.find((b) => new RegExp('\\b' + size[1] + 'B').test(b.engine)); if (hit) return hit.id;
  if (/(schnellst|kleinst|leichtest|sparsam)/.test(q)) return same[0].id;
  if (family) { const have = ok.filter((b) => installed(b.id)), l = have.length ? have : ok; return (l[l.length - 1] || same[0]).id; }
  if (/(stärkst|klügst|schlau|beste|maximal|most)/.test(q)) return (ok[ok.length - 1] || BASES[0]).id;
  return null;
}

module.exports = { BASES, offered, get, twin, totalBytes, fileUrl, recommend, fits, slow, resolve, GB };
