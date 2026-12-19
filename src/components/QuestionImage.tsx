import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import { Maximize2, X } from 'lucide-react';
import { getQuestionImage } from '../api';
import { cn } from '../lib/utils';

import { inlineImage } from '../lib/questionImages';

export function QuestionImage({
  src = '',
  alt = '',
  small = false,
}: {
  src?: string;
  alt?: string;
  small?: boolean;
}) {
  const label = alt || '题图';
  const host = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const [original, setOriginal] = useState(false);
  const [open, setOpen] = useState(false);
  const digest = /^qp-img-([a-f0-9]{64})$/.exec(src)?.[1] || '';
  useEffect(() => {
    const node = host.current;
    if (!node || !digest) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '360px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [digest]);
  useEffect(() => {
    setFailed(false);
    setOriginal(false);
  }, [src]);
  const image = useQuery({
    queryKey: ['question-image', digest],
    queryFn: () => getQuestionImage(digest),
    enabled: !!digest && visible,
    staleTime: Infinity,
    gcTime: 60000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const url = digest ? image.data : src;
  if (failed || image.isError || (!digest && !inlineImage.test(src)))
    return (
      <span className="text-sm text-amber-700 dark:text-amber-300">
        〔{label} 暂不可用，请重新导入本地图片〕
      </span>
    );
  return (
    <span
      ref={host}
      className="inline-block max-w-full align-middle"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {url ? (
        <Dialog.Root
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            setOriginal(false);
          }}
        >
          <Dialog.Trigger asChild>
            <button
              type="button"
              aria-label={'放大查看' + label}
              title="点击放大"
              onClick={(e) => {
                e.preventDefault();
                setOpen(true);
              }}
              className="relative block max-w-full cursor-zoom-in overflow-hidden rounded-lg border border-slate-200 bg-white p-1 focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <img
                src={url}
                alt={label}
                decoding="async"
                onError={() => setFailed(true)}
                className={cn(
                  'block h-auto w-auto max-w-full object-contain',
                  small ? 'max-h-16 max-w-28' : 'max-h-[45vh]',
                )}
              />
              <Maximize2
                aria-hidden
                size={20}
                className="absolute bottom-1 right-1 rounded bg-white/90 p-1 text-slate-600"
              />
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[200] bg-slate-950/85" />
            <Dialog.Content
              aria-describedby={undefined}
              className="fixed inset-4 z-[201] flex flex-col overflow-hidden rounded-xl bg-slate-900 text-white shadow-lg"
            >
              <div className="flex items-center gap-4 px-5 py-3">
                <Dialog.Title className="min-w-0 flex-1 truncate text-sm font-semibold">
                  {label}
                </Dialog.Title>
                <button
                  type="button"
                  className="rounded-md bg-slate-700 px-3 py-1.5 text-sm hover:bg-slate-600"
                  onClick={() => setOriginal((v) => !v)}
                >
                  {original ? '适应窗口' : '查看原图'}
                </button>
                <Dialog.Close
                  type="button"
                  aria-label="关闭图片"
                  className="rounded p-2 hover:bg-slate-700"
                >
                  <X size={20} />
                </Dialog.Close>
              </div>
              <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-3">
                <img
                  alt={label}
                  src={url}
                  className={cn(
                    'mx-auto bg-white',
                    original ? 'max-w-none' : 'size-full object-contain',
                  )}
                />
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      ) : (
        <span className="inline-block rounded bg-slate-100 p-3 text-sm text-slate-500">
          载入题图…
        </span>
      )}
    </span>
  );
}
