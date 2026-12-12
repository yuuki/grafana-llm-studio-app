import React, { useState, useEffect } from 'react';
import { Button, Input } from '@grafana/ui';
import { MetricCatalogItem } from '../../ir/types';
import { copyTextWithFallback } from '../../report/markdownExport';
import { StudioTranslateFn } from './types';

export function Elapsed({ t }: { t: StudioTranslateFn }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return <span>{t('workflow.elapsed', { seconds })}</span>;
}

export function ComposerTools({
  catalog,
  append,
  t,
}: {
  catalog: MetricCatalogItem[];
  append: (text: string) => void;
  t: StudioTranslateFn;
}) {
  const [filter, setFilter] = useState('');
  const matches = catalog.filter((m) =>
    [m.name, m.help, m.type].join(' ').toLowerCase().includes(filter.trim().toLowerCase())
  );
  return (
    <>
      <details>
        <summary>{t('workflow.examples')}</summary>
        {(['red', 'use', 'kube'] as const).map((key) => (
          <p key={key}>
            <Button size="sm" variant="secondary" onClick={() => append(t(`workflow.${key}`))}>
              {t('workflow.insert')}
            </Button>{' '}
            {t(`workflow.${key}`)}
          </p>
        ))}
      </details>
      {catalog.length > 0 && (
        <details>
          <summary>{t('workflow.browse', { count: catalog.length })}</summary>
          <Input
            aria-label={t('workflow.find')}
            placeholder={t('workflow.find')}
            value={filter}
            onChange={(e) => setFilter(e.currentTarget.value)}
          />
          <div style={{ maxHeight: 220, overflow: 'auto' }}>
            {!matches.length && t('workflow.noMatch')}
            {matches.map((m) => (
              <p key={m.name}>
                <Button size="sm" variant="secondary" onClick={() => append(m.name)}>
                  {t('workflow.insert')}
                </Button>{' '}
                <code>{m.name}</code> {m.type} {m.unit}
                <br />
                {m.help}
              </p>
            ))}
          </div>
        </details>
      )}
    </>
  );
}

// Compare leaf paths so inserting a property does not shift every subsequent line.
export function jsonChanges(before: string, after: string) {
  function flatten(value: unknown, path: string, map: Map<string, string>) {
    if (value && typeof value === 'object' && Object.keys(value).length) {
      for (const [key, v] of Object.entries(value)) {
        flatten(v, path + '/' + key, map);
      }
    } else {
      map.set(path, JSON.stringify(value));
    }
    return map;
  }
  const a = flatten(JSON.parse(before), '', new Map());
  const b = flatten(JSON.parse(after), '', new Map());
  return Array.from(new Set([...a.keys(), ...b.keys()]))
    .filter((key) => a.get(key) !== b.get(key))
    .map((key) => key + '  ' + (a.get(key) ?? '—') + ' → ' + (b.get(key) ?? '—'))
    .join('\n');
}

export function JsonInspector({
  t,
  text,
  previous,
  testId,
}: {
  t: StudioTranslateFn;
  text: string;
  previous?: string;
  testId: string;
}) {
  const [filter, setFilter] = useState('');
  const [fold, setFold] = useState(false);
  const [diff, setDiff] = useState(false);
  const [copied, setCopied] = useState<boolean>();
  const content = diff && previous ? jsonChanges(previous, text) || t('workflow.unchanged') : text;
  const lines = content
    .split('\n')
    .filter((line) =>
      filter ? line.toLowerCase().includes(filter.toLowerCase()) : diff || !fold || !line.startsWith('    ')
    );
  return (
    <div style={{ minWidth: 0 }}>
      <Input
        value={filter}
        aria-label={t('workflow.find')}
        placeholder={t('workflow.find')}
        onChange={(e) => setFilter(e.currentTarget.value)}
      />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBlock: 8 }}>
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => setCopied(await copyTextWithFallback(text))}
        >
          {t('workflow.copy')}
        </Button>
        <Button size="sm" disabled={!!filter || diff} variant="secondary" onClick={() => setFold(!fold)}>
          {t(fold ? 'workflow.unfold' : 'workflow.fold')}
        </Button>
        {previous && (
          <Button size="sm" variant="secondary" onClick={() => setDiff(!diff)}>
            {t(diff ? 'workflow.full' : 'workflow.changes')}
          </Button>
        )}
        {copied !== undefined && (
          <span role="status">{t(copied ? 'workflow.copied' : 'workflow.copyFailed')}</span>
        )}
      </div>
      <pre
        data-testid={testId}
        style={{
          overflow: 'auto',
          maxHeight: 520,
          padding: 12,
          fontSize: 12,
          background: 'color-mix(in srgb, currentColor 6%, transparent)',
        }}
      >
        {lines.join('\n') || t('workflow.noMatch')}
      </pre>
    </div>
  );
}
