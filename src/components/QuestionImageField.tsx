import { imageMarkers } from '../lib/questionImages';
import { useRef, useState, type ClipboardEvent } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { QuestionImage } from './QuestionImage';
import { cn } from '../lib/utils';

const formats = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const max = 8 * 1024 * 1024;

function readPicture(file: File) {
  return new Promise<string>((resolve, reject) => {
    if (!formats.includes(file.type) || file.size > max)
      return reject(new Error('请选用 8 MB 以内的 PNG、JPEG、WebP 或 GIF 图片'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('图片读取失败，请重新选择'));
    reader.onload = () => resolve('![题图](' + reader.result + ')');
    reader.readAsDataURL(file);
  });
}

// The text control only sees short markers. Preserve all other Markdown verbatim.
export function QuestionImageField({
  value,
  onChange,
  rows,
  placeholder,
  className,
}: {
  value: string;
  onChange: (text: string) => void;
  rows?: number;
  placeholder?: string;
  className?: string;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const { visible, pictures, expand, prefix } = imageMarkers(value);
  const latest = useRef({ onChange, value });
  latest.current = { onChange, value };
  async function insert(files: File[]) {
    if (!files.length || reading) return;
    setError('');
    const start = input.current?.selectionStart ?? visible.length;
    const end = input.current?.selectionEnd ?? start;
    setReading(true);
    try {
      const tokens = await Promise.all(files.map(readPicture));
      if (!input.current || latest.current.value !== value) return;
      latest.current.onChange(
        expand(visible.slice(0, start)) +
          tokens.join(rows ? '\n' : ' ') +
          expand(visible.slice(end)),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取图片失败');
    } finally {
      setReading(false);
    }
  }
  function paste(e: ClipboardEvent) {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      void insert(files);
    }
  }
  return (
    <div className="min-w-0 flex-1">
      <div className={cn(!rows && 'flex items-center gap-1')}>
        <textarea
          rows={rows ?? 1}
          ref={input}
          className={cn(
            'ui-control w-full px-3 py-2 text-sm leading-6 placeholder:text-gray-400',
            !rows && 'resize-y',
            className,
          )}
          value={visible}
          onChange={(e) => onChange(expand(e.target.value))}
          onPaste={paste}
          placeholder={placeholder}
          readOnly={reading}
        />
        <input
          type="file"
          aria-label={'为' + placeholder + '选择图片'}
          hidden
          ref={picker}
          multiple
          accept={formats.join(',')}
          onChange={(e) => {
            void insert(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <button
          type="button"
          disabled={reading}
          onClick={() => picker.current?.click()}
          aria-label={'插入图片 · ' + placeholder}
          title="插入图片，也可以在输入框粘贴截图"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-primary hover:bg-blue-50 dark:hover:bg-slate-800"
        >
          <ImagePlus size={17} />
          {rows && (reading ? '读取中…' : '插入图片')}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      {pictures.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-2">
          {pictures.map((pic, i) => (
            <div
              key={i}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs dark:bg-slate-800"
            >
              <span>图{i + 1}</span>
              <QuestionImage small src={pic.src} alt={pic.alt} />
              <button
                type="button"
                aria-label={'删除图片 ' + (i + 1)}
                className="p-1 hover:text-danger"
                onClick={() => onChange(expand(visible.replace(prefix + (i + 1) + '】', '')))}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
