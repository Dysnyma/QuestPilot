import CodeAwareText from '../components/CodeAwareText';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { readTextFile, selectChaoxingFile, supplementChaoxingAnswers } from '../api';
import { ActionButton, AlertBanner, PageHeader, SurfaceCard } from '../components/ui';

const sourceLabel = (source: string | null) =>
  source === 'official' ? '官方答案' : source === 'reference' ? '本地参考答案' : '原答案';

export default function SupplementAnswers() {
  const { bankId } = useParams();
  const client = useQueryClient();
  const [file, setFile] = useState<{ name: string; contents: string }>();
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof supplementChaoxingAnswers>>>();
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState(0);

  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  const choose = () =>
    void run(async () => {
      const result = await selectChaoxingFile();
      if (!result.success || !result.filePath) return;
      const path = result.filePath;
      setFile(undefined);
      setPreview(undefined);
      setUpdated(0);
      const contents = await readTextFile(path);
      setFile({ contents, name: path.split(/[/\\]/).pop() || path });
      const report = await supplementChaoxingAnswers(Number(bankId), contents);
      setPreview(report);
      setSelected(report.changes.filter((row) => !row.current).map((row) => row.questionId));
    });

  const apply = () =>
    void run(async () => {
      if (!file || !preview) return;
      const report = await supplementChaoxingAnswers(
        Number(bankId),
        file.contents,
        preview.changes.filter((row) => selected.includes(row.questionId)),
      );
      setUpdated(report.updated);
      setPreview(undefined);
      await client.invalidateQueries();
    });

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="补入批改页"
        subtitle="按学习通原题号核对答案，可选择要写回原题库的题目。"
        actions={
          <Link
            className="text-sm font-semibold text-primary"
            to={'/question-preview?bankId=' + bankId}
          >
            返回题库
          </Link>
        }
      />
      <SurfaceCard padding="p-5" className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <ActionButton onClick={choose} disabled={busy}>
            选择批改页或参考答案 JSON
          </ActionButton>
          {file && <span className="text-sm">{file.name}</span>}
        </div>
        {error && <AlertBanner type="danger">{error}</AlertBanner>}
        {updated > 0 && <AlertBanner type="success">已更新 {updated} 道题的答案。</AlertBanner>}
        {preview && (
          <>
            <p className="text-sm">
              可更新 {preview.changes.length} 题，已一致 {preview.unchanged} 题，未匹配{' '}
              {preview.unmatched.length} 项，仍待补 {preview.missing.length} 题。
            </p>
            {preview.unmatched.length > 0 && (
              <p className="break-words text-sm text-amber-700 dark:text-amber-300">
                未匹配 {preview.unmatched.join('、')}
              </p>
            )}
            {preview.missing.length > 0 && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                仍待补 {preview.missing.join('、')}
              </p>
            )}
            <div className="max-h-[55vh] space-y-2 overflow-y-auto">
              {preview.changes.map((row) => (
                <label
                  key={row.questionId}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm dark:border-slate-700"
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    disabled={busy}
                    checked={selected.includes(row.questionId)}
                    onChange={(event) =>
                      setSelected((ids) =>
                        event.target.checked
                          ? [...ids, row.questionId]
                          : ids.filter((id) => id !== row.questionId),
                      )
                    }
                  />
                  <span className="min-w-0 space-y-1">
                    <strong>{row.number ? '第 ' + row.number + ' 题' : row.sourceId}</strong>
                    {row.current && (
                      <span className="block break-words">
                        {sourceLabel(row.currentSource)} ·{' '}
                        {row.current.includes('![') ? (
                          <CodeAwareText text={row.current} />
                        ) : (
                          row.current
                        )}
                      </span>
                    )}
                    <span className="block whitespace-pre-wrap break-words">
                      {sourceLabel(row.source)} ·{' '}
                      {row.proposed.includes('![') ? (
                        <CodeAwareText text={row.proposed} />
                      ) : (
                        row.proposed
                      )}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {preview.changes.length > 0 && (
              <ActionButton disabled={busy || !selected.length} onClick={apply}>
                写入选中的 {selected.length} 题
              </ActionButton>
            )}
          </>
        )}
      </SurfaceCard>
    </div>
  );
}
