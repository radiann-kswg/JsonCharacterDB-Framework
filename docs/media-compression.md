# VRM・動画の軽量化

`data/` に置く AI 生成 VRM と動画（MP4）を、公開用に軽くする手順。上流では GitHub Pages の公開サイトからこれらを除き、[Cloudflare R2 から配信](./api-sw-spec.md)している。本フレームワークで同じ構成を使う場合は、公開対象の設定と Worker のルート設定が別途必要になる。

## いつ行うか

- VRM・GLB・MP4 を追加、または差し替えたとき。**コミットの前**に行う（先にコミットすると、重い版が Git の履歴に残り続ける）。
- `100BeautiesLab-CharacterVRMs` から入れ直したとき。原本は軽くしていないので、毎回掛け直す。

## 対象

| 対象 | 扱い |
| --- | --- |
| typedef で `isAIGeneration: true` と宣言した `<category>_VRMPath` / `<category>_MP4Path` のファイル | 軽くする |
| 基準 VRM（`corefolder_VRMPath`）と、`isAIGeneration` が `true` でない欄 | 掛けない |
| 人力で作った静止画、サムネイルなどの画像すべて | 掛けない |
| `100BeautiesLab-CharacterVRMs` の原本 | 掛けない（編集と Unity ではこちらを使う） |

ツールは宣言を見て対象を選ぶ。新しい欄を足すときは、先に `isAIGeneration` を宣言する。印が無くて対象にならないファイルは、印を推測で足さず User に確認する。

## 手順

1. 同じ作業コピーで、ほかの作業が VRM・動画を書き換えていないか確かめる。
2. `node tools/compress-media.mjs` で対象と公開容量を見る（変更しない）。
3. `node tools/compress-media.mjs --write` で変換する。検査に合格したものだけが置き換わり、変更前のファイルは `.cache/compress-media/<日時>/` に残る。
4. 変えたモデルと動画を実際のページで開き、番号プレートなどの重なった面、曲面の陰影、表情、動きを見る。
5. `npm test` を通す。
6. 前後の容量と確認した内容を `_work_in_progress/` に残し、User に報告する。コミットは User の指示に従う。

一部だけ掛けるときは `node tools/compress-media.mjs --write <パス>...`。元に戻すときは、控えのファイルを同じパスへ書き戻す。控えは `npm run cache:clean:write` で 14 日後から削除の対象になるので、原本が別に無いファイルは先に退避する。

動画には H.264 の Media Foundation エンコーダー（`h264_mf`）が入った ffmpeg と、GPU のある Windows が要る。PATH に無ければ、環境変数 `FFMPEG` か `--ffmpeg <パス>` で渡す（Live2D Cubism 付属の ffmpeg で動作を確認した）。VRM だけなら ffmpeg は要らない。

## 変換の決まり

- **VRM・GLB**: glTF 標準拡張 `KHR_mesh_quantization` を使う。同梱の three.js がそのまま読む。法線・骨の番号・ウェイトを 8bit にし、全属性が同じ頂点をまとめる（表情モーフ入りはまとめない）。
- **頂点座標と三角形の並びは変えない**。座標を丸めると、280 の額の番号プレートのように重なりの薄い面がちらつく。
- **動画は二度掛けしない**。掛けるたびに画質が落ちる。ツールは未コミットの動画だけを扱い、処理済みの動画には目印を付ける。コミット済みの動画をパスで指定するときは、処理済みでないことを確かめる（2026-12-26 に処理した 27 本には目印が無い）。
- 動画は 1 本ずつ変換する。GPU エンコーダーは並行すると失敗する。
- 検査の下限（法線 1 度、ウェイト 0.01、SSIM 0.985、コマ数の一致）を、通すために緩めない。失敗したファイルは元のまま残るので、原因を調べる。

## 容量が増えてきたら

公開サイトの合計（R2 から配信する VRM・GLB・MP4 を除く）が **850 MB** を超えたら、User に相談する。

VRM・GLB・MP4 をさらに軽くしたいときの候補は meshopt 圧縮（2026-12-26 の試作で、VRM・GLB 401 MB → 177 MB）。デコーダーの同梱と `vrmViewer.js` の変更、表示の確認が要る。

Git LFS は GitHub Pages では使えない（[GitHub の説明](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-git-large-file-storage)）。
