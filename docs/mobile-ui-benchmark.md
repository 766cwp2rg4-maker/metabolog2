# 代謝ログ：モバイルUI比較と刷新方針

2026年12月15日。iPhone・Android向け5製品の公式ヘルプと公開画面例を比較。実機の操作性、各プランの機能差、性能は未検証。以下は設計判断で、実装済みの機能一覧ではない。

## 参考にした画面と操作

| アプリ | 公式資料で確認したこと | 代謝ログへの示唆 |
| --- | --- | --- |
| あすけん | ホームでPFCの「あと何g」と「摂取／目標」を切り替えられる。記録確認中の栄養表示は開閉できる。Myセットは定番の組み合わせをまとめて追加し、分量を個別に変えられる。 | まず残りを見せ、内訳は必要なときに開く。再入力は定番から始める。 |
| カロミル | 食事画面に日次サマリー、週の「帳尻合わせ」で摂取合計と週間目標を表示。食品検索・履歴・Myメニューの入口がある。 | 1日の超過だけで判断せず、週合計と日別の実績・予定を分けて見せる。検索は履歴と登録済み食品を優先する。 |
| MacroFactor | 日・週の摂取／残り、摂取と消費の長期比較を使い分ける。食品検索に履歴や定番があり、Quick Addで栄養値を直接記録できる。 | 今日の目標、週予算、体重・消費の推移を階層化する。検索せずにPFCを記録できる入口を残す。 |
| MyFitnessPal | 検索結果の「＋」で表示された分量のまま追加して検索に残れる。食品名を開けば量を調整できる。 | 分量とkcalを見せたうえで「そのまま追加」と「量を見て調整」を分ける。 |
| Cronometer | 日記上部は要約から詳細へ進める。日付の矢印とカレンダー、下部の追加ボタン、記録行からの編集がある。 | 日付・追加・編集の入口を表に出して、分析項目を日常の記録画面に並べすぎない。 |

- あすけん：[PFC表示と入力中の栄養](https://more.asken.jp/article/30231/)、[Myセット](https://more.asken.jp/article/26640/)、[検索のコツ](https://more.asken.jp/article/30954/)。
- カロミル：[iOS／Androidの食事画面](https://support.calomeal.com/hc/ja/articles/4404642517785-%E9%A3%9F%E4%BA%8B%E7%94%BB%E9%9D%A2%E3%81%AE%E3%81%94%E7%B4%B9%E4%BB%8B)、[週の帳尻合わせ](https://support.calomeal.com/hc/ja/articles/4402361182617-%E5%B8%B3%E5%B0%BB%E5%90%88%E3%82%8F%E3%81%9B%E3%81%AE%E8%A6%8B%E6%96%B9)、[食事検索](https://support.calomeal.com/hc/ja/articles/4404642824217-%E9%A3%9F%E4%BA%8B%E3%82%92%E6%A4%9C%E7%B4%A2%E3%81%97%E3%81%A6%E8%A8%98%E9%8C%B2%E3%81%99%E3%82%8B)。
- MacroFactor：[ダッシュボード](https://help.macrofactorapp.com/en/articles/225-understanding-the-widgets-at-the-top-of-the-dashboard)、[食事記録](https://help.macrofactorapp.com/en/articles/215-how-to-log-food-in-macrofactor)、[Quick Add](https://help.macrofactorapp.com/en/articles/41-quick-add-calories-and-macros-to-your-food-log)。
- MyFitnessPal：[Quick Log](https://support.myfitnesspal.com/hc/en-us/articles/360032622491-Getting-started-with-Quick-Log)。
- Cronometer：[モバイルの日記画面](https://support.cronometer.com/hc/en-us/articles/360018593112-Mobile-Diary-Overview)。

## 今回の刷新で優先すること

1. **今日の判断を最初の画面で。** 残りkcalを大きく表示し、摂取／目標とPFCを近くに置く。超過は赤色だけでなく「○ kcal超過」と書く。体重・体脂肪・消費の推移は専用画面に分ける。
2. **片手で毎日の記録。** 画面下に「＋記録」を置き、食事・体重にすぐ進める。食事は最近の食品・食品メモ・検索・数値の直接入力を使い分け、米は専用入口を残す。朝昼夕の分類は必須にしない。
3. **週予算は予定と結果を混同しない。** 実績、日別目標、週間の残りを区別し、未記録を0 kcalの摂取として見せない。端末で確定した週間予定は従来どおり同期より優先する。6日分を入れたあと、保存済みの週間目標からの残りを指定日に入れる操作は、変更を見てから保存する。
4. **指と読み上げで操作できる。** 主な操作は44 × 44 CSS pxを目安にし、色だけ・スワイプだけの操作に頼らない。アイコンに操作名、数値に単位を添え、文字拡大・ダークモード・画面下端のセーフエリア・キーボード表示時に主要操作が隠れないかを確認する。参考：[タッチ領域（WCAG 2.2 AAA）](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html)、[色の使い方](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)、[スワイプの代替](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html)。

## 今回は採らないもの

- 定番の複数品セットや複数品をまとめて調整して保存する操作は次の候補。まず現在の食品メモ・履歴から迷わず登録できることを優先する。
- 写真AI、商用食品データベース、バーコード連携、バッジ・連続記録、曜日や運動連動での目標自動調整、ネイティブアプリ化は対象外。
- 既存の食事・体重・筋トレ記録、保存キー、計算式、同期／GPT連携の仕様をUI刷新のために変更しない。競合製品の画面画像、配色、文言は移植しない。
