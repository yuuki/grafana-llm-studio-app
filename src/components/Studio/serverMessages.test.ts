import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { DEFAULT_LOCALE, setStudioLocale, t } from '../../i18n';
import { localizeServerMessage } from './serverMessages';

const JAPANESE = /[぀-ヿ一-鿿]/;

function backendMessages(): string[] {
  const dir = join(process.cwd(), 'pkg/jobs');
  return readdirSync(dir)
    .filter((name) => name.endsWith('.go') && !name.endsWith('_test.go'))
    .flatMap((name) =>
      readFileSync(join(dir, name), 'utf8')
        .split('\n')
        .filter((line) => !line.trim().startsWith('//'))
        .flatMap((line) => Array.from(line.matchAll(/"((?:[^"\\]|\\.)*)"/g), (m) => m[1]))
    )
    .filter((text) => JAPANESE.test(text))
    .map((text) => text.replace(/%%v/g, 'detail').replace(/%[sqv]/g, 'x'));
}

describe('localizeServerMessage', () => {
  afterEach(() => setStudioLocale(DEFAULT_LOCALE));

  test('covers every Japanese text of the backend job manager', async () => {
    await setStudioLocale('en');
    const messages = backendMessages();
    expect(messages.length).toBeGreaterThan(20);
    expect(messages.filter((m) => JAPANESE.test(localizeServerMessage(m, t)))).toEqual([]);
  });

  test('keeps the surrounding text and the details', async () => {
    await setStudioLocale('en');
    expect(
      localizeServerMessage('HTTP 422: パッチ後の PromQL 検査に失敗しました: panel-1: parse error', t)
    ).toBe('HTTP 422: PromQL check of the edit failed: panel-1: parse error');
    expect(localizeServerMessage('Changed panel-1 to timeseries', t)).toBe('Changed panel-1 to timeseries');
  });

  test('describes a restored copy as a restore, not as an import', async () => {
    await setStudioLocale('ja');
    const text = localizeServerMessage(
      '既存ダッシュボードを安全な IR ドラフトとしてインポートしました。検証・プレビューを実行して内容を確認してください。',
      t
    );
    expect(text).toBe(t('serverMessage.restored'));
    expect(text).not.toContain('インポート');
  });
});
