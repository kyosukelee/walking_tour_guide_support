# tour_guide_support(第1段階: 登録と保存)

表示名は「Tour Guide Support」。

徒歩で案内する観光ガイド本人の耳に、道順・時間・話す内容を届けるアプリ。
このリポジトリは設計書の **第1段階「登録と保存」** の実装です。

## 第1段階でできること

- ルートの登録(名前は日本語・英語・韓国語、予定所要時間)
- 地点と道順の通知点を、歩く順に1本で並べる(上下ボタンで並べ替え)
- 地点の座標は「今いる場所で登録」(誤差が10m以下になるまで最長15秒測る)か、座標・Googleマップの URL の貼り付け
- 地点ごとのネタ帳: 読み上げ用の要点と画面用の詳細メモを言語別に持つ(要点は1行の目安字数を表示)
- 案内の言語で回るのに足りないもの(位置・名前・要点の抜け)の一覧
- 画面の言語(日・英・韓)と案内の言語を別々に選べる
- 端末内(IndexedDB)に自動保存。オフラインで起動・登録できる(PWA)
- バックアップの書き出し・読み込み(JSON)、ルートの複製

## 構成

```
src/core/       画面に依存しない共通部分(Expo 版でもそのまま使う)
  types.ts      7テーブルの型(routes, spots, talks, turns, tours, tour_logs, settings)
  ports.ts      差し替え口: Storage(保存)、LocationProvider(位置情報)
  repo.ts       登録・並べ替え・削除・抜けの確認・バックアップ
  i18n.ts       3言語の文言辞書
  geo.ts        座標の読み取り、距離計算
src/adapters/pwa/  PWA 用の実装(IndexedDB、Geolocation API、service worker)
src/screens/    画面(ホーム、ルート編集、地点・ネタ帳、設定)
```

地点(spots)と道順の通知点(turns)の `order` はルート内の通し番号で、2つを1本の順番として扱います。

## 開発

```bash
npm install
npm run dev      # 開発サーバー
npm test         # 単体テスト(保存処理・バックアップ・座標・辞書)
npm run e2e      # ビルドしてブラウザで通し操作(オフライン起動まで)
npm run build    # dist/ を Cloudflare Pages などに置けばそのまま動く
```

位置情報と service worker は https か localhost でしか動きません。スマホで試すときは Cloudflare Pages などに置いて https で開いてください。

## サンプルルート

`samples/peace-route1.json` は、広島ピースツーリズムのリーフレット(2024年7月発行)の徒歩ルート1「被爆当時の痕跡を残す被爆建造物を巡るルート」をもとにした6地点のルートです。
設定画面の「ファイルから読み込む」で入ります。地点名は3言語で入っていますが、座標・道順の通知点・ネタは空なので、現地と本人で入れます。
