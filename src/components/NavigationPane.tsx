import React, { useMemo, useState } from 'react';
import { Button, Input } from '@fluentui/react-components';
import {
  CheckmarkCircle16Regular,
  Dismiss16Regular,
  Search16Regular,
  Warning16Regular,
} from '@fluentui/react-icons';
import type { AlignedBlock } from '../types/document';
import { isBlankBlock, isBlockFormatSynced } from '../utils/documentSync';

interface NavigationPaneProps {
  blocks: AlignedBlock[];
  activeBlockId: string | null;
  onSelectBlock: (blockId: string) => void;
  onClose: () => void;
}

type NavFilter = 'all' | 'headings' | 'unreviewed' | 'flagged' | 'drift';

export const NavigationPane: React.FC<NavigationPaneProps> = ({
  blocks,
  activeBlockId,
  onSelectBlock,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<NavFilter>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return blocks
      .map((block, index) => ({ block, index }))
      .filter(({ block }) => {
        if (block.type === 'pageBreak' || isBlankBlock(block)) return false;
        if (filter === 'headings') {
          if (!block.type.startsWith('heading')) return false;
        } else if (filter === 'unreviewed') {
          if (block.reviewStatus !== 'draft') return false;
        } else if (filter === 'flagged') {
          if (block.reviewStatus !== 'flagged') return false;
        } else if (filter === 'drift') {
          if (isBlockFormatSynced(block)) return false;
        }

        if (!q) return true;
        const ta = block.tamilText.toLowerCase();
        const en = block.englishText.toLowerCase();
        const tableStr =
          block.type === 'table'
            ? [
                ...(block.tamilTable?.headers ?? []),
                ...(block.tamilTable?.rows.flat() ?? []),
                ...(block.englishTable?.headers ?? []),
                ...(block.englishTable?.rows.flat() ?? []),
              ]
                .join(' ')
                .toLowerCase()
            : '';
        return ta.includes(q) || en.includes(q) || tableStr.includes(q);
      });
  }, [blocks, query, filter]);

  return (
    <aside
      aria-label="Document Navigation Pane"
      className="no-print w-56 shrink-0 bg-[#FAF9F8] dark:bg-[#222222] border-r border-[#E1DFDD] dark:border-[#3D3D3D] flex flex-col h-full overflow-hidden"
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-[#EDEBE9] dark:border-[#333333]">
        <h2 className="text-xs font-semibold text-[#242424] dark:text-[#F3F2F1] tracking-tight">
          Navigation
        </h2>
        <Button
          size="small"
          appearance="subtle"
          icon={<Dismiss16Regular />}
          aria-label="Close Navigation Pane"
          onClick={onClose}
        />
      </div>

      <div className="p-2 space-y-2 border-b border-[#EDEBE9] dark:border-[#333333]">
        <Input
          size="small"
          contentBefore={<Search16Regular />}
          placeholder="Search Tamil / English..."
          value={query}
          onChange={(_, data) => setQuery(data.value)}
          aria-label="Search segments"
          style={{ width: '100%' }}
        />

        <div
          className="flex items-center justify-between gap-0.5"
          role="group"
          aria-label="Filter segments"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'headings', label: 'Heads' },
              { id: 'unreviewed', label: 'Draft' },
              { id: 'flagged', label: 'Flag' },
              { id: 'drift', label: 'Drift' },
            ] as { id: NavFilter; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-1.5 py-1 text-[11px] rounded-[4px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                filter === item.id
                  ? 'bg-[#185ABD] text-white font-medium'
                  : 'text-[#605E5C] dark:text-[#B3B0AD] hover:bg-[#EDEBE9] dark:hover:bg-[#323232]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {filtered.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-[#605E5C] dark:text-[#A19F9D]">
            No matching segments found.
          </div>
        ) : (
          filtered.map(({ block, index }) => {
            const isSelected = block.id === activeBlockId;
            const synced = isBlockFormatSynced(block);
            const labelEn =
              block.type === 'table'
                ? `Table (${block.englishTable?.rows.length ?? 0} rows)`
                : block.englishText || '(Empty English segment)';
            const labelTa =
              block.type === 'table'
                ? `அட்டவணை (${block.tamilTable?.rows.length ?? 0} வரிசைகள்)`
                : block.tamilText || '(காலியான தமிழ் பகுதி)';

            return (
              <button
                key={block.id}
                type="button"
                onClick={() => onSelectBlock(block.id)}
                className={`w-full text-left px-2.5 py-2 rounded-[4px] transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#EBF3FC] dark:bg-[#1E3A5F] text-[#103F91] dark:text-white'
                    : 'hover:bg-[#F3F2F1] dark:hover:bg-[#2C2C2C] text-[#323130] dark:text-[#E1DFDD]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#605E5C] dark:text-[#A19F9D] mb-0.5 tabular-nums">
                  <span>
                    #{index + 1} · {block.type.replace('heading', 'H')}
                  </span>
                  <span className="flex items-center gap-1">
                    {!synced && (
                      <span className="text-[#C50F1F] dark:text-[#FF99A4] font-medium">
                        Drift
                      </span>
                    )}
                    {block.reviewStatus === 'approved' && (
                      <CheckmarkCircle16Regular className="text-[#107C10] dark:text-[#6CCB5F]" />
                    )}
                    {block.reviewStatus === 'flagged' && (
                      <Warning16Regular className="text-[#D97706]" />
                    )}
                  </span>
                </div>
                <div className="text-xs font-medium truncate">{labelEn}</div>
                <div className="text-[11px] font-tamil text-[#605E5C] dark:text-[#A19F9D] truncate mt-0.5">
                  {labelTa}
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
