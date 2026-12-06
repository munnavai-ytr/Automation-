'use client';

import * as React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';

function CodeBlock({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const [copied, setCopied] = React.useState(false);

  const languageMatch = className?.match(/language-([a-zA-Z0-9_-]+)/);
  const language = languageMatch?.[1] ?? 'code';

  const extractText = (node: React.ReactNode): string => {
    if (typeof node === 'string') return node;
    if (typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(extractText).join('');
    if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
      return extractText(node.props.children);
    }
    return '';
  };

  const codeText = extractText(children).replace(/\n$/, '');

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-white/[0.09] bg-[#070a10]">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-white/[0.025] px-3.5 py-2">
        <span className="font-mono text-[11px] text-slate-400">
          {language}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/[0.07] hover:text-white transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-xs leading-relaxed font-mono text-slate-200">
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}

export function MarkdownRenderer({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'text-[15px] sm:text-[15.5px] text-slate-100/95 leading-[1.6] space-y-3 break-words',
        '[&_p]:leading-[1.6] [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5',
        '[&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1.5',
        '[&_h1]:font-display [&_h1]:text-lg [&_h1]:font-semibold [&_h1]:text-slate-100 [&_h1]:pt-2',
        '[&_h2]:font-display [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-slate-100 [&_h2]:pt-1.5',
        '[&_h3]:font-display [&_h3]:text-[15px] [&_h3]:font-semibold [&_h3]:text-slate-100 [&_h3]:pt-1',
        '[&_blockquote]:border-l [&_blockquote]:border-white/[0.2] [&_blockquote]:pl-3.5 [&_blockquote]:text-slate-400 [&_blockquote]:italic',
        '[&_table]:w-full [&_table]:border-collapse [&_table]:text-xs [&_table]:my-2.5',
        '[&_th]:border [&_th]:border-white/[0.1] [&_th]:bg-white/[0.04] [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-medium',
        '[&_td]:border [&_td]:border-white/[0.08] [&_td]:px-2.5 [&_td]:py-1.5',
        '[&_hr]:border-white/[0.08] [&_hr]:my-3.5',
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ children }) {
            if (
              React.isValidElement<{
                className?: string;
                children?: React.ReactNode;
              }>(children)
            ) {
              return (
                <CodeBlock className={children.props.className}>
                  {children.props.children}
                </CodeBlock>
              );
            }
            return <CodeBlock>{children}</CodeBlock>;
          },
          code({ className: codeClassName, children }) {
            const isBlock = Boolean(codeClassName?.includes('language-'));
            if (isBlock) {
              return <code className={codeClassName}>{children}</code>;
            }
            return (
              <code className="rounded-md border border-white/[0.08] bg-white/[0.06] px-1.5 py-0.5 font-mono text-[12px] text-indigo-200">
                {children}
              </code>
            );
          },
          a({ href, children }) {
            const safeHref =
              href &&
              (href.startsWith('https://') ||
                href.startsWith('http://') ||
                href.startsWith('/'))
                ? href
                : undefined;
            if (!safeHref) {
              return <span>{children}</span>;
            }
            return (
              <a
                href={safeHref}
                target={safeHref.startsWith('http') ? '_blank' : undefined}
                rel={
                  safeHref.startsWith('http') ? 'noopener noreferrer' : undefined
                }
                className="text-indigo-300 underline underline-offset-2 hover:text-indigo-200 transition-colors"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
