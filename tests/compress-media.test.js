/**
 * compress-media の対象選びと VRM 変換のテスト
 */
import { describe, it, expect } from "vitest";
import { buildGlb, compressGlb, isCompressible, parseGlb, readAccessor, verifyGlb } from "../tools/compress-media.mjs";

/** 4 頂点（うち 2 つは同じ値）・2 三角形の最小モデル */
function sampleGlb() {
  const arrays = [
    new Float32Array([0.1, 0, 0, 1, 0, 0, 0, 1, 0, 0.1, 0, 0]),
    new Float32Array([0, 0, 1, 0, 0.6, 0.8, 1, 0, 0, 0, 0, 1]),
    new Uint16Array([0, 1, 2, 0]),
  ];
  let byteOffset = 0;
  const bufferViews = arrays.map((a) => ({ buffer: 0, byteOffset, byteLength: a.byteLength, end: (byteOffset += a.byteLength) })).map(({ end, ...view }) => view);
  const accessors = [["VEC3", 5126, 4], ["VEC3", 5126, 4], ["SCALAR", 5123, 6]].map(([type, componentType, count], bufferView) => ({ bufferView, type, componentType, count }));
  arrays[2] = new Uint16Array([0, 1, 2, 3, 2, 1]);
  bufferViews[2].byteLength = 12;
  const bin = Buffer.concat(arrays.map((a) => Buffer.from(a.buffer)));
  return buildGlb({ asset: { version: "2.0" }, buffers: [{ byteLength: bin.length }], bufferViews, accessors, meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2 }] }] }, bin);
}

describe("compressGlb", () => {
  it("同じ頂点をまとめ、座標を変えず、処理済みは null を返す", () => {
    const before = sampleGlb();
    const after = compressGlb(before);
    const glb = parseGlb(after);
    expect(glb.json.accessors[0].count).toBe(3);
    expect([...readAccessor(glb, 0).slice(0, 3)]).toEqual([Math.fround(0.1), 0, 0]);
    expect(verifyGlb(before, after).normalDegrees).toBeLessThan(1);
    expect(compressGlb(after)).toBeNull();
  });

  it("頂点属性の一部だけを別のメッシュと共有していても、両方の形を保つ", () => {
    const { json, bin } = parseGlb(sampleGlb());
    json.accessors.push(structuredClone(json.accessors[1])); // 座標は共有、法線は別
    json.meshes.push({ primitives: [{ attributes: { POSITION: 0, NORMAL: 3 }, indices: 2 }] });
    const before = buildGlb(json, bin);
    const after = compressGlb(before);
    const [a, b] = parseGlb(after).json.meshes.map((m) => m.primitives[0].attributes);
    expect(a.POSITION).not.toBe(b.POSITION);
    expect(verifyGlb(before, after).normalDegrees).toBeLessThan(1);
  });

  it("座標が変わったファイルを検査で落とす", () => {
    const after = compressGlb(sampleGlb());
    const { json, bin } = parseGlb(after);
    const broken = Buffer.from(bin);
    broken.writeFloatLE(0.2, json.bufferViews[json.accessors[0].bufferView].byteOffset);
    expect(() => verifyGlb(sampleGlb(), buildGlb(json, broken))).toThrow("POSITION");
  });
});

describe("isCompressible", () => {
  const typedef = () => ({ $DefType: [{ hashTag: "corefolder_VRMPath", isAIGeneration: false }, { hashTag: "corefolderWip_VRMPath", isAIGeneration: true }] });
  it.each([
    ["data/Works_A/VRMs/DB_P/corefolderWip/5/a.vrm", true],
    ["data/Works_A/VRMs/DB_P/corefolder/4/a.vrm", false],
    ["data/Works_A/VRMs/DB_P/unknown/4/a.vrm", false],
    ["data/Works_A/VRMs/DB_P/corefolderWip/5/a.png", false],
  ])("%s → %s", (file, expected) => expect(isCompressible(file, typedef)).toBe(expected));
});
