import React from 'react';
import { Button, Slider } from '@fluentui/react-components';
import { Add16Regular, Subtract16Regular } from '@fluentui/react-icons';
import type { DocumentMetrics } from '../types/document';
import { clampZoom, MAX_ZOOM, MIN_ZOOM } from '../utils/zoom';

interface StudioStatusBarProps {
  metrics: DocumentMetrics;
  activeSegmentNumber: number;
  formatSyncLocked: boolean;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  onSyncAllClick: () => void;
}

export const StudioStatusBar: React.FC<StudioStatusBarProps> = ({
  metrics,
  activeSegmentNumber,
  formatSyncLocked,
  zoom,
  onZoomChange,
  onSyncAllClick,
}) => {
  return (
    <footer
      className="no-print h-7 px-3 bg-[#F3F2F1] dark:bg-[#242424] border-t border-[#E1DFDD] dark:border-[#3D3D3D] flex items-center justify-between gap-4 text-[11px] text-[#605E5C] dark:text-[#C8C6C4] shrink-0 select-none tabular-nums"
      role="contentinfo"
    >
      <div className="flex items-center gap-2.5 overflow-hidden whitespace-nowrap">
        <span>
          Segment {activeSegmentNumber} of {metrics.totalSegments}
        </span>
        <span aria-hidden="true">·</span>
        <span>Tamil: {metrics.tamilWords} words</span>
        <span aria-hidden="true">·</span>
        <span>English: {metrics.englishWords} words</span>
        <span aria-hidden="true" className="hidden md:inline">
          ·
        </span>
        <span className="hidden md:inline">
          Approved: {metrics.approvedSegments}/{metrics.totalSegments}
        </span>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <span className="hidden sm:inline">
          Format Sync: {formatSyncLocked ? 'Locked' : 'Unlocked'}
        </span>
        <span aria-hidden="true" className="hidden sm:inline">
          ·
        </span>
        {metrics.driftedSegments > 0 ? (
          <button
            type="button"
            onClick={onSyncAllClick}
            className="text-[#C50F1F] dark:text-[#FF99A4] font-medium hover:underline cursor-pointer"
          >
            {metrics.driftedSegments} drift — Fix Parity
          </button>
        ) : (
          <span className="text-[#107C10] dark:text-[#6CCB5F] font-medium">
            Parity 100%
          </span>
        )}

        <div className="flex items-center gap-1 ml-1">
          <Button
            size="small"
            appearance="subtle"
            icon={<Subtract16Regular />}
            aria-label="Zoom out"
            onClick={() => onZoomChange(clampZoom(zoom - 10))}
            style={{ minWidth: 22, height: 22, padding: 0 }}
          />
          <div className="w-20 flex items-center">
            <Slider
              size="small"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={5}
              value={zoom}
              aria-label="Document zoom"
              onChange={(_, data) => onZoomChange(data.value)}
            />
          </div>
          <Button
            size="small"
            appearance="subtle"
            icon={<Add16Regular />}
            aria-label="Zoom in"
            onClick={() => onZoomChange(clampZoom(zoom + 10))}
            style={{ minWidth: 22, height: 22, padding: 0 }}
          />
          <span className="w-9 text-right">{zoom}%</span>
        </div>
      </div>
    </footer>
  );
};
