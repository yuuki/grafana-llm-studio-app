import { TranslationKey } from '../../i18n';
import { StudioTranslateFn } from './types';

/**
 * The backend writes job summaries and errors in Japanese (`pkg/jobs`), also into stored job
 * records. Map these fixed texts to UI strings so that they follow the Grafana language.
 * Capture groups become the placeholders named in `vars`; the rest of the text stays as is.
 * `serverMessages.test.ts` fails when the backend gains a text that is missing here.
 */
const SERVER_MESSAGES: ReadonlyArray<readonly [RegExp, TranslationKey, ...string[]]> = [
  [
    /初期ドラフトを生成しました。検証・プレビューを実行して内容を確認してください。/,
    'serverMessage.generated',
  ],
  [
    /既存ダッシュボード \((.+?)\) を安全な IR ドラフトとしてインポートしました。検証・プレビューを実行して内容を確認してください。/,
    'serverMessage.imported',
    'uid',
  ],
  // Only restored copies go through the import route without an import source.
  [
    /既存ダッシュボードを安全な IR ドラフトとしてインポートしました。検証・プレビューを実行して内容を確認してください。/,
    'serverMessage.restored',
  ],
  [/直前のドラフト状態を取り消して復元しました。/, 'serverMessage.undone'],
  [
    /構文エラーのパネルを修復しました。変更パネルを再検証してください。/,
    'serverMessage.repaired',
  ],
  [
    /選択スコープに利用可能なメトリクス候補がありません。メトリクス名を捏造せず中断しました。/,
    'serverMessage.noCandidates',
  ],
  [/生成はキャンセルされました。/, 'serverMessage.cancelled'],
  [
    /処理がキャンセルされたためドラフトは変更されていません。/,
    'serverMessage.cancelledUnchanged',
  ],
  [/実行中の処理をキャンセルしました。/, 'serverMessage.cancelledRunning'],
  [
    /要求に合致するメトリクスが選択スコープ内に見つかりませんでした。/,
    'serverMessage.noMatchingMetrics',
  ],
  [/カタログ外のメトリクス参照を検出し拒否しました:/, 'serverMessage.unknownMetric'],
  [/修復パッチ JSON 検査に失敗しました:/, 'serverMessage.repairSchemaFailed'],
  [/修復パッチ適用に失敗しました:/, 'serverMessage.repairApplyFailed'],
  [/修復後の (\S+)\/スコープ検査に失敗しました:/, 'serverMessage.repairQueryFailed', 'dialect'],
  [/自動修復に失敗しました:/, 'serverMessage.repairFailed'],
  [/IR JSON Schema 検査に失敗しました:/, 'serverMessage.schemaFailed'],
  [/IR\/(\S+) 検査に失敗しました:/, 'serverMessage.queryFailed', 'dialect'],
  [/パッチ JSON 検査に失敗しました:/, 'serverMessage.patchSchemaFailed'],
  [/パッチ適用に失敗しました:/, 'serverMessage.patchApplyFailed'],
  [/パッチ後の (\S+) 検査に失敗しました:/, 'serverMessage.patchQueryFailed', 'dialect'],
  [
    /対象パネル指定 \((.+?)\) に反するパッチ操作 \((.+?)\) を拒否しました/,
    'serverMessage.wrongPanel',
    'panel',
    'operation',
  ],
  [
    /修復パッチが対象外パネル\/操作 \((.+?)\) を含んでいたため拒否しました/,
    'serverMessage.repairWrongPanel',
    'operation',
  ],
  [/修復パッチによるデータソース変更は禁止されています/, 'serverMessage.repairDatasource'],
  [
    /修復パッチは失敗パネルの (\S+) クエリのみ変更可能です/,
    'serverMessage.repairQueryOnly',
    'dialect',
  ],
  [
    /修復パッチによるクエリ方言変更 \((.+?) -> (.+?)\) は禁止されています/,
    'serverMessage.repairDialect',
    'from',
    'to',
  ],
];

export function localizeServerMessage(text: string, t: StudioTranslateFn): string {
  return SERVER_MESSAGES.reduce(
    (current, [pattern, key, ...vars]) =>
      current.replace(pattern, (_match, ...groups: string[]) =>
        t(key, Object.fromEntries(vars.map((name, i) => [name, groups[i]])))
      ),
    text
  );
}
