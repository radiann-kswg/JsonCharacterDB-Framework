/**
 * compress-media - 公開用の AI 生成 VRM / GLB と動画（MP4）を軽くするツール
 *
 * @description
 * 読み込みの待ち時間とリポジトリの容量を抑えるため、`data/` へ置く AI 生成モデルと動画を軽くします。
 * 対象は typedef で `isAIGeneration: true` と宣言した `<category>_VRMPath` / `<category>_MP4Path` のファイルだけです。
 * 基準 VRM（`corefolder`）・静止画・宣言の無い欄は対象になりません。手順の正典は `docs/media-compression.md`。
 *
 * - VRM / GLB: glTF 標準拡張 `KHR_mesh_quantization`。頂点座標と三角形の並びは変えない（座標を丸めると、
 *   重なりの薄い面がちらつく）。処理済みのファイルは拡張の有無で見分けて飛ばす。
 * - MP4: H.264 で再エンコードする。二度掛けを避けるため、git で未コミットのもの（または引数で指定したもの）だけを扱う。
 *
 * 既存ツールと同じく **plan がデフォルト**で、置き換えは `--write` を付けたときだけ行います。
 * 置き換える前のファイルは `.cache/compress-media/<日時>/` に控えます。
 *
 * 使い方:
 *   node tools/compress-media.mjs                      # 対象と公開容量を表示（変更しない）
 *   node tools/compress-media.mjs --write              # 変換して検査し、合格したものだけ置き換える
 *   node tools/compress-media.mjs --write <path>...    # 指定したファイルだけ
 *   node tools/compress-media.mjs --ffmpeg <ffmpeg.exe> # 既定は環境変数 FFMPEG、無ければ PATH の ffmpeg
 *
 * @author 100BeautiesLab.
 * @version 1.0.0
 * @dependencies node:child_process, node:crypto, node:fs, node:path, node:url（動画だけ ffmpeg）
 */

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mediaTypeOf } from "../pkg/cloudflare/media.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const QUANTIZATION = "KHR_mesh_quantization";
/** 再エンコード済みの動画に付ける目印（mp4 の comment） */
const VIDEO_MARK = "creationsdb-compress-media";
/** 動画の検査に使う SSIM の下限。2026-12-26 の 27 本は最低 0.9872 だった */
const MIN_SSIM = 0.985;
/** 公開サイトの上限と、置き場を見直す目安（10 進の MB） */
const LIMIT_MB = 1000;
const REVIEW_MB = 850;

const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

/**
 * GLB / VRM を JSON とバイナリに分ける
 * @param {Buffer} file - ファイルの中身
 * @returns {{ json: object, bin: Buffer }} glTF の JSON とバイナリ
 */
export function parseGlb(file) {
  if (file.toString("latin1", 0, 4) !== "glTF" || file.readUInt32LE(4) !== 2) throw new Error("glTF 2.0 のバイナリではない");
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.toString("utf8", 20, 20 + jsonLength));
  const start = 28 + jsonLength;
  return { json, bin: file.subarray(start, start + file.readUInt32LE(20 + jsonLength)) };
}

/** 4 の倍数へ切り上げる */
const align4 = (n) => (n + 3) & ~3;

/** JSON とバイナリを GLB にまとめる */
export function buildGlb(json, bin) {
  const text = Buffer.from(JSON.stringify(json));
  const out = Buffer.alloc(28 + align4(text.length) + align4(bin.length));
  out.write("glTF", 0, "latin1");
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(align4(text.length), 12);
  out.write("JSON", 16, "latin1");
  out.fill(0x20, 20, 20 + align4(text.length));
  text.copy(out, 20);
  const at = 20 + align4(text.length);
  out.writeUInt32LE(align4(bin.length), at);
  out.write("BIN\0", at + 4, "latin1");
  bin.copy(out, at + 8);
  return out;
}

/** accessor を隙間なしの型付き配列として読む（元の配列は変えない） */
export function readAccessor({ json, bin }, index) {
  const accessor = json.accessors[index];
  const view = json.bufferViews[accessor.bufferView];
  const Type = TYPES[accessor.componentType];
  const width = COMPONENTS[accessor.type] * Type.BYTES_PER_ELEMENT;
  const stride = view.byteStride ?? width;
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const bytes = new Uint8Array(accessor.count * width);
  for (let i = 0; i < accessor.count; i++) bytes.set(bin.subarray(start + i * stride, start + i * stride + width), i * width);
  return new Type(bytes.buffer);
}

/** 法線を 8bit へ丸める（1 頂点 4 バイト。最後の 1 バイトは詰め物） */
function quantizeNormals(values) {
  const out = new Int8Array((values.length / 3) * 4);
  for (let i = 0, o = 0; i < values.length; i += 3, o += 4) {
    const length = Math.hypot(values[i], values[i + 1], values[i + 2]) || 1;
    for (let k = 0; k < 3; k++) out[o + k] = Math.round((values[i + k] / length) * 127);
  }
  return out;
}

/** ウェイトを合計 255 の 8bit へ丸める（端数は最大のウェイトへ寄せる） */
function quantizeWeights(values) {
  const out = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i += 4) {
    let sum = 0;
    let top = i;
    for (let k = i; k < i + 4; k++) {
      if (values[k] > values[top]) top = k;
      sum += out[k] = Math.round(values[k] * 255);
    }
    out[top] += 255 - sum;
  }
  return out;
}

/** 頂点属性を軽い形式へ置き換える。対象外の属性は元の値のまま返す */
function quantizeAttribute(name, accessor, values) {
  if (name === "NORMAL" && values instanceof Float32Array) return { values: quantizeNormals(values), componentType: 5120, normalized: true };
  if (name.startsWith("WEIGHTS_") && values instanceof Float32Array) return { values: quantizeWeights(values), componentType: 5121, normalized: true };
  if (name.startsWith("JOINTS_") && values.every((v) => v < 256)) return { values: Uint8Array.from(values), componentType: 5121 };
  return { values, componentType: accessor.componentType, normalized: accessor.normalized };
}

/**
 * VRM / GLB のメッシュを量子化する
 *
 * @param {Buffer} file - 元のファイル
 * @returns {Buffer|null} 軽くしたファイル。処理済みなら null
 * @throws {Error} 想定外の構造（三角形以外など）のとき。呼び出し側はそのファイルを触らない
 */
export function compressGlb(file) {
  const source = parseGlb(file);
  if (source.json.extensionsUsed?.some((name) => name === QUANTIZATION || /meshopt|draco/i.test(name))) return null;
  const json = structuredClone(source.json);
  const primitives = json.meshes.flatMap((mesh) => mesh.primitives);
  // 表情モーフは頂点番号で対応するので、モーフ入りのファイルでは頂点をまとめない
  const hasMorph = primitives.some((p) => p.targets?.length);

  /** @type {Map<number, Uint8Array>} accessor 番号 → 書き出すバイト列 */
  const output = new Map();
  const vertexAccessors = new Set();
  const groups = new Map();
  for (const p of primitives) {
    if ((p.mode ?? 4) !== 4 || p.indices === undefined) throw new Error("番号付きの三角形以外のメッシュがある");
    const key = JSON.stringify(Object.entries(p.attributes).sort());
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const usedIndices = new Set();
  for (const [key, members] of groups) {
    const attributes = JSON.parse(key).map(([name, from]) => {
      // 別の組とも共有する属性は、頂点のまとめ方が組ごとに違うので複製する
      const index = vertexAccessors.has(from) ? json.accessors.push(structuredClone(source.json.accessors[from])) - 1 : from;
      vertexAccessors.add(index);
      if (index !== from) for (const p of members) p.attributes[name] = index;
      const q = quantizeAttribute(name, source.json.accessors[from], readAccessor(source, from));
      const bytes = new Uint8Array(q.values.buffer);
      return { index, ...q, bytes, stride: bytes.length / source.json.accessors[from].count };
    });
    const count = attributes[0].bytes.length / attributes[0].stride;
    // 全属性が同じ値の頂点を 1 つにまとめる。残す順は最初に現れた順
    const remap = new Uint32Array(count);
    const kept = [];
    const seen = new Map();
    for (let v = 0; v < count; v++) {
      const id = hasMorph ? v : attributes.map((a) => Buffer.from(a.bytes.buffer, v * a.stride, a.stride).toString("latin1")).join("");
      let to = seen.get(id);
      if (to === undefined) seen.set(id, (to = kept.push(v) - 1));
      remap[v] = to;
    }
    for (const a of attributes) {
      const bytes = new Uint8Array(kept.length * a.stride);
      kept.forEach((from, to) => bytes.set(a.bytes.subarray(from * a.stride, (from + 1) * a.stride), to * a.stride));
      output.set(a.index, bytes);
      Object.assign(json.accessors[a.index], { count: kept.length, componentType: a.componentType }, a.normalized ? { normalized: true } : {});
    }
    const Index = kept.length < 65536 ? Uint16Array : Uint32Array;
    const local = new Map();
    for (const p of members) {
      const from = p.indices;
      if (!local.has(from)) {
        // 同じ番号列を別の頂点の組でも使うときは、付け直す番号が違うので複製する
        const to = usedIndices.has(from) ? json.accessors.push(structuredClone(source.json.accessors[from])) - 1 : from;
        usedIndices.add(from);
        local.set(from, to);
        output.set(to, new Uint8Array(Index.from(readAccessor(source, from), (v) => remap[v]).buffer));
        json.accessors[to].componentType = Index === Uint16Array ? 5123 : 5125;
      }
      p.indices = local.get(from);
    }
  }

  const chunks = [];
  const views = [];
  let length = 0;
  const addView = (bytes, extra = {}) => {
    chunks.push(bytes, Buffer.alloc(align4(bytes.length) - bytes.length));
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, ...extra });
    length += align4(bytes.length);
    return views.length - 1;
  };
  const copyView = (index) => {
    const v = source.json.bufferViews[index];
    const start = v.byteOffset ?? 0;
    return addView(source.bin.subarray(start, start + v.byteLength), v.byteStride ? { byteStride: v.byteStride } : {});
  };
  json.accessors.forEach((a, i) => {
    if (a.sparse) {
      if (output.has(i)) throw new Error("頂点属性か面の番号が sparse になっている");
      if (a.bufferView !== undefined) a.bufferView = copyView(a.bufferView);
      a.sparse.indices.bufferView = copyView(a.sparse.indices.bufferView);
      a.sparse.values.bufferView = copyView(a.sparse.values.bufferView);
    } else if (a.bufferView !== undefined) {
      const bytes = output.get(i) ?? new Uint8Array(readAccessor(source, i).buffer);
      a.bufferView = addView(bytes, vertexAccessors.has(i) ? { byteStride: bytes.length / a.count } : {});
      delete a.byteOffset;
    }
  });
  for (const image of json.images ?? []) if (image.bufferView !== undefined) image.bufferView = copyView(image.bufferView);
  json.bufferViews = views;
  json.buffers = [{ byteLength: length }];
  for (const key of ["extensionsUsed", "extensionsRequired"]) json[key] = [...new Set([...(json[key] ?? []), QUANTIZATION])];
  return buildGlb(json, Buffer.concat(chunks));
}

/**
 * 変換の前後を三角形の頂点ごとに照合する
 *
 * @param {Buffer} before - 元のファイル
 * @param {Buffer} after - 軽くしたファイル
 * @returns {{ normalDegrees: number, weight: number }} 法線の角度とウェイトの最大誤差
 * @throws {Error} 座標・骨の番号・その他の属性・メッシュ以外の定義のどれかが変わったとき
 */
export function verifyGlb(before, after) {
  const a = parseGlb(before);
  const b = parseGlb(after);
  const strip = ({ json }) => JSON.stringify({ ...json, accessors: 0, bufferViews: 0, buffers: 0, extensionsUsed: 0, extensionsRequired: 0,
    images: json.images?.map((image) => ({ ...image, bufferView: 0 })), meshes: json.meshes.map((m) => ({ ...m, primitives: m.primitives.map((p) => ({ ...p, indices: 0, attributes: Object.keys(p.attributes) })) })) });
  if (strip(a) !== strip(b)) throw new Error("メッシュ以外の定義が変わった");
  const imageBytes = ({ json, bin }) => (json.images ?? []).filter((i) => i.bufferView !== undefined).map((i) => json.bufferViews[i.bufferView]).map((v) => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
  const imagesB = imageBytes(b);
  if (!imageBytes(a).every((bytes, i) => bytes.equals(imagesB[i]))) throw new Error("テクスチャが変わった");

  const meshAccessors = new Set();
  const error = { normalDegrees: 0, weight: 0 };
  const cache = [new Map(), new Map()];
  const read = (which, index) => {
    if (!cache[which].has(index)) cache[which].set(index, readAccessor(which ? b : a, index));
    return cache[which].get(index);
  };
  a.json.meshes.forEach((mesh, m) => mesh.primitives.forEach((pa, n) => {
    const pb = b.json.meshes[m].primitives[n];
    const ia = read(0, pa.indices);
    const ib = read(1, pb.indices);
    meshAccessors.add(pa.indices);
    if (ia.length !== ib.length) throw new Error("三角形の数が変わった");
    for (const [name, index] of Object.entries(pa.attributes)) {
      meshAccessors.add(index);
      const va = read(0, index);
      const accessorB = b.json.accessors[pb.attributes[name]];
      const vb = read(1, pb.attributes[name]);
      const size = COMPONENTS[a.json.accessors[index].type];
      const step = vb.length / accessorB.count;
      const quantized = accessorB.componentType !== a.json.accessors[index].componentType;
      for (let i = 0; i < ia.length; i++) {
        const oa = ia[i] * size;
        const ob = ib[i] * step;
        if (name === "NORMAL" && quantized) {
          const la = Math.hypot(va[oa], va[oa + 1], va[oa + 2]);
          const lb = Math.hypot(vb[ob], vb[ob + 1], vb[ob + 2]);
          if (!la) continue;
          const cos = (va[oa] * vb[ob] + va[oa + 1] * vb[ob + 1] + va[oa + 2] * vb[ob + 2]) / (la * lb);
          error.normalDegrees = Math.max(error.normalDegrees, (Math.acos(Math.min(1, cos)) * 180) / Math.PI);
        } else {
          for (let k = 0; k < size; k++) {
            if (name.startsWith("WEIGHTS_") && quantized) error.weight = Math.max(error.weight, Math.abs(va[oa + k] - vb[ob + k] / 255));
            else if (va[oa + k] !== vb[ob + k]) throw new Error(`${name} の値が変わった`);
          }
        }
      }
    }
  }));
  // 動き・表情など、メッシュ本体以外の数値は 1 ビットも変えない
  a.json.accessors.forEach((accessor, i) => {
    if (meshAccessors.has(i) || accessor.bufferView === undefined) return;
    if (!Buffer.from(read(0, i).buffer).equals(Buffer.from(read(1, i).buffer))) throw new Error(`accessor ${i} の値が変わった`);
  });
  if (!(error.normalDegrees <= 1 && error.weight <= 0.01)) throw new Error(`誤差が大きい: 法線 ${error.normalDegrees} 度 / ウェイト ${error.weight}`);
  return error;
}

/**
 * ファイルが typedef で `isAIGeneration: true` と宣言された欄のものか
 *
 * @param {string} file - リポジトリ直下からの `/` 区切りのパス
 * @param {(work: string) => unknown} readTypedef - 作品フォルダ名から `db_type.json` の中身を返す関数
 * @returns {boolean} 圧縮してよい欄なら true。宣言が無い・判定できないものは false
 */
export function isCompressible(file, readTypedef) {
  const match = /^data\/(Works_[^/]+)\/(VRMs|MP4s)\/DB_[^/]+\/([^/]+)\/.+\.(vrm|glb|mp4)$/.exec(file);
  if (!match || (match[2] === "MP4s") !== (match[4] === "mp4")) return false;
  const tag = `${match[3]}_${match[2] === "VRMs" ? "VRMPath" : "MP4Path"}`;
  const found = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.hashTag === tag) found.push(node.isAIGeneration === true);
    Object.values(node).forEach(walk);
  };
  walk(readTypedef(match[1]));
  return found.length > 0 && found.every(Boolean);
}

/** 動画を再エンコードし、コマ数と SSIM を検査する。GPU エンコーダーは並行すると失敗するので 1 本ずつ呼ぶ */
function compressVideo(ffmpeg, source, target) {
  const run = (args) => {
    const result = spawnSync(ffmpeg, ["-hide_banner", "-nostdin", ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
    if (result.error || result.status !== 0) throw new Error(`ffmpeg が失敗した: ${result.error?.message ?? result.stderr.slice(-400)}`);
    return result.stderr;
  };
  run(["-y", "-i", source, "-map", "0:v:0", "-map", "0:a?", "-c:a", "copy", "-c:v", "h264_mf", "-hw_encoding", "1", "-rate_control", "quality", "-quality", "60",
    "-pix_fmt", "nv12", "-movflags", "+faststart", "-metadata", `comment=${VIDEO_MARK}`, target]);
  const frames = (file) => Number(run(["-i", file, "-map", "0:v:0", "-c", "copy", "-f", "null", "-"]).match(/frame=\s*(\d+)/g)?.at(-1).replace(/\D/g, ""));
  const [before, after] = [frames(source), frames(target)];
  if (!before || before !== after) throw new Error(`コマ数が違う: ${before} → ${after}`);
  const ssim = Number(run(["-i", target, "-i", source, "-lavfi", "[0:v][1:v]ssim", "-f", "null", "-"]).match(/All:([\d.]+)/)?.[1]);
  if (!(ssim >= MIN_SSIM)) throw new Error(`SSIM ${ssim} が下限 ${MIN_SSIM} を下回った`);
  return `SSIM ${ssim.toFixed(4)}`;
}

/** CLI 本体（直接実行時のみ） */
function main(argv) {
  process.chdir(REPO_ROOT);
  const ffmpegAt = argv.indexOf("--ffmpeg");
  const ffmpeg = ffmpegAt >= 0 ? argv[ffmpegAt + 1] : process.env.FFMPEG || "ffmpeg";
  const write = argv.includes("--write");
  const only = argv.filter((arg, i) => !arg.startsWith("--") && (ffmpegAt < 0 || i !== ffmpegAt + 1)).map((arg) => path.relative(REPO_ROOT, path.resolve(arg)).replaceAll("\\", "/"));

  const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\0").filter(Boolean);
  const files = [...new Set(git("ls-files", "-z", "-co", "--exclude-standard"))].filter((f) => fs.existsSync(f));
  const uncommitted = new Set([...git("diff", "--name-only", "-z", "HEAD"), ...git("ls-files", "-z", "-o", "--exclude-standard")]);
  // VRM・GLB・MP4 は R2 から配信し、公開サイトには載せない
  const totalMB = () => files.filter((f) => !mediaTypeOf(f)).reduce((sum, f) => sum + fs.statSync(f).size, 0) / 1e6;
  const typedefs = new Map();
  const readTypedef = (work) => {
    if (!typedefs.has(work)) typedefs.set(work, JSON.parse(fs.readFileSync(`data/${work}/DataBases/db_type.json`, "utf8")));
    return typedefs.get(work);
  };

  const unknown = only.filter((f) => !files.includes(f) || !isCompressible(f, readTypedef));
  if (unknown.length) throw new Error(`対象にできないファイル: ${unknown.join(", ")}`);
  const targets = files.filter((f) => {
    if ((only.length && !only.includes(f)) || !/\.(vrm|glb|mp4)$/.test(f) || !isCompressible(f, readTypedef)) return false;
    if (f.endsWith(".mp4")) return (only.length > 0 || uncommitted.has(f)) && !fs.readFileSync(f).includes(VIDEO_MARK);
    return !parseGlb(fs.readFileSync(f)).json.extensionsUsed?.includes(QUANTIZATION);
  });

  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const backupRoot = path.join(".cache", "compress-media", stamp);
  let failed = 0;
  for (const file of targets) {
    const before = fs.statSync(file).size;
    const label = `${file} (${(before / 1e6).toFixed(2)} MB)`;
    if (!write) {
      console.log(`  対象: ${label}`);
      continue;
    }
    const temp = path.join(backupRoot, "work" + path.extname(file));
    fs.mkdirSync(backupRoot, { recursive: true });
    try {
      const original = fs.readFileSync(file);
      let note;
      if (file.endsWith(".mp4")) note = compressVideo(ffmpeg, file, temp);
      else {
        const result = compressGlb(original);
        if (!result) throw new Error("別の圧縮拡張が使われている");
        const error = verifyGlb(original, result);
        note = `法線 ${error.normalDegrees.toFixed(2)} 度 / ウェイト ${error.weight.toFixed(4)}`;
        fs.writeFileSync(temp, result);
      }
      const after = fs.statSync(temp).size;
      if (after >= before) {
        console.log(`  そのまま: ${label} 軽くならない`);
        continue;
      }
      const backup = path.join(backupRoot, file);
      fs.mkdirSync(path.dirname(backup), { recursive: true });
      fs.writeFileSync(backup, original);
      const hash = (f) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");
      if (hash(backup) !== hash(file)) throw new Error("変換中に元のファイルが変わった");
      fs.copyFileSync(temp, file);
      console.log(`  置き換え: ${label} → ${(after / 1e6).toFixed(2)} MB / ${note}`);
    } catch (error) {
      failed++;
      console.error(`  失敗（元のまま）: ${label} ${error.message}`);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }

  const total = totalMB();
  console.log(`[compress-media] 対象 ${targets.length} 件${failed ? ` / 失敗 ${failed} 件` : ""}。公開サイトの合計（R2 配信分を除く） ${total.toFixed(1)} MB（上限 ${LIMIT_MB} MB）`);
  if (total >= REVIEW_MB) console.log(`[compress-media] ${REVIEW_MB} MB を超えたので、置き場の見直しを User に相談してね（docs/media-compression.md）。`);
  if (!write && targets.length) console.log("[compress-media] 実行するなら --write を付けてね。");
  if (write && targets.length > failed) console.log(`[compress-media] 変更前のファイルは ${backupRoot} にあるよ。`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2));
}
