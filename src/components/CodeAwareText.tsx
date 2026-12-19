import { memo, type ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import { QuestionImage } from './QuestionImage';
import { localImage } from '../lib/questionImages';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github.css';
import { preprocessLatex } from '../features/ai-chat/utils/latex';
import { cn } from '../lib/utils';

type CodeAwareTextProps = {
  text?: ReactNode;
  className?: string;
};

type MarkdownComponentProps = {
  children?: ReactNode;
  className?: string;
  href?: string;
};

/**
 * 题目内容统一渲染组件。
 *
 * 支持完整 Markdown（GFM）、LaTeX 数学公式（$...$ / $$...$$ / \(...\) / \[...\]，
 * 由 KaTeX 渲染）以及带语法高亮的代码块（highlight.js）。
 *
 * 题库数据约定：题干写入 `questions.content`（Markdown），主代码块写入
 * `questions.code`（独立高亮渲染）；题干中的行内代码直接用反引号。
 */
const markdownComponents = {
  img: ({ src, alt }: { src?: string; alt?: string }) => <QuestionImage src={src} alt={alt} />,
  p: ({ children, className }: MarkdownComponentProps) => (
    <p className={cn('mb-1.5 last:mb-0', className)}>{children}</p>
  ),
  ul: ({ children }: MarkdownComponentProps) => (
    <ul className="mb-1.5 list-disc pl-4">{children}</ul>
  ),
  ol: ({ children }: MarkdownComponentProps) => (
    <ol className="mb-1.5 list-decimal pl-4">{children}</ol>
  ),
  li: ({ children }: MarkdownComponentProps) => <li className="mb-0.5">{children}</li>,
  code: ({ className, children }: MarkdownComponentProps) => (
    <code className={cn('font-mono text-[0.92em]', className)}>{children}</code>
  ),
  pre: ({ children }: MarkdownComponentProps) => (
    <pre className="my-1.5 overflow-x-auto rounded-lg bg-gray-100/70 p-2.5 text-sm leading-relaxed dark:bg-gray-700/60">
      {children}
    </pre>
  ),
  table: ({ children }: MarkdownComponentProps) => (
    <table className="my-1.5 w-full border-collapse border border-gray-200 text-sm dark:border-gray-500">
      {children}
    </table>
  ),
  th: ({ children }: MarkdownComponentProps) => (
    <th className="border border-gray-200 bg-gray-100 px-2 py-1 dark:border-gray-500 dark:bg-gray-600">
      {children}
    </th>
  ),
  td: ({ children }: MarkdownComponentProps) => (
    <td className="border border-gray-200 px-2 py-1 dark:border-gray-500">{children}</td>
  ),
  blockquote: ({ children }: MarkdownComponentProps) => (
    <blockquote className="my-1.5 border-l-4 border-blue-200 pl-3 text-gray-600 italic dark:text-gray-300">
      {children}
    </blockquote>
  ),
  a: ({ href, children }: MarkdownComponentProps) => (
    <a
      href={href}
      className="text-primary hover:underline"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),
};

const CodeAwareText = memo(function CodeAwareText({ text, className }: CodeAwareTextProps) {
  if (text == null || text === '') return null;

  const value = String(text);

  return (
    <span className={cn('break-words leading-relaxed', className)}>
      <ReactMarkdown
        urlTransform={(url, key) =>
          key === 'src' && localImage(url) ? url : defaultUrlTransform(url)
        }
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={markdownComponents}
      >
        {preprocessLatex(value)}
      </ReactMarkdown>
    </span>
  );
});

export default CodeAwareText;
