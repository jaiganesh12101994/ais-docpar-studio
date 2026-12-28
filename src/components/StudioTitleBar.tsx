import React, { useEffect } from 'react';
import { Button, Tooltip } from '@fluentui/react-components';
import {
  ArrowRedo20Regular,
  ArrowUndo20Regular,
  FolderOpen20Regular,
} from '@fluentui/react-icons';

declare global {
  interface Window {
    /** Present only in the desktop window (see desktop/preload.cjs). */
    docparDesktop?: { setTitleBar: (color: string) => void; readyToClose: (saved: boolean) => void };
  }
}

interface StudioTitleBarProps {
  darkMode: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenFileBackstage: () => void;
}

/** In the desktop window this bar is also the window's title bar: Windows draws its own buttons at the right end. */
export const StudioTitleBar: React.FC<StudioTitleBarProps> = ({
  darkMode,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenFileBackstage,
}) => {
  useEffect(() => {
    window.docparDesktop?.setTitleBar(darkMode ? '#1B1A19' : '#185ABD');
  }, [darkMode]);

  return (
    <header
      className="app-title-bar no-print flex items-center px-3 h-10 bg-[#185ABD] dark:bg-[#1B1A19] text-white border-b border-black/15 dark:border-[#3D3D3D] shrink-0 select-none"
      role="banner"
    >
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="flex items-center gap-2 pr-2 border-r border-white/20">
          {/* AIS Brand Kit: the A with its star is the logo for small sizes. */}
          <svg viewBox="90 118 188 142" fill="currentColor" className="h-5 w-auto" aria-hidden="true">
            <path d="M92.17 238.71l41.15 0.04 26.11 -40.08c3.27,-4.88 24.87,-36.62 26.95,-38.64 0.37,-0.36 0.26,-0.26 0.56,-0.48 1.94,2.17 4.4,6.96 6.15,9.68 2.06,3.19 4,6.48 6.1,9.79 4.2,6.63 8.04,13.2 12.15,19.94l24.08 39.75 40.66 0c0,-2.68 -7.39,-14.19 -8.88,-16.6l-30.13 -47.46c-6.71,-10.62 -13.51,-21.22 -20.31,-31.56 -3.77,-5.75 -6.52,-10.79 -11.38,-14.37 -5.02,-3.7 -13.43,-5.38 -20.95,-4.62 -8.9,0.9 -12.3,4.54 -16.34,9.5 -1.85,2.27 -3.51,4.72 -5.43,7.26l-54.72 74.75c-2.58,3.67 -15.57,21.56 -15.77,23.09z" />
            <path d="M158.82 210.51c28.67,3.35 26.75,32.23 28.32,35.41 0.94,-12.77 4.47,-25.73 15.72,-31.69 4.65,-2.46 6.97,-2.27 11.85,-3.83 -13.48,-3.25 -20.81,-8 -25.07,-20.78 -0.74,-2.21 -1.23,-3.89 -1.62,-6.15 -0.18,-1.05 -0.38,-2.2 -0.52,-3.36 -0.06,-0.51 -0.09,-1.1 -0.15,-1.58 -0.05,-0.39 -0.07,-0.59 -0.17,-0.97 -0.03,-0.1 -0.07,-0.2 -0.09,-0.29l-0.23 -0.55c-2.14,14.46 -5.7,27.53 -22.01,32.32 -1.75,0.51 -4.76,0.83 -6.03,1.48z" />
          </svg>
          <span className="font-semibold text-sm tracking-tight whitespace-nowrap">
            AIS-DocPar Studio
          </span>
        </div>

        <Tooltip content="Open or Export Documents (.docx)" relationship="label">
          <Button
            appearance="subtle"
            size="small"
            icon={<FolderOpen20Regular />}
            onClick={onOpenFileBackstage}
            aria-label="Open or Export Documents"
            style={{ color: '#FFFFFF' }}
          />
        </Tooltip>

        <Tooltip content="Undo (Ctrl+Z)" relationship="label">
          <Button
            appearance="subtle"
            size="small"
            icon={<ArrowUndo20Regular />}
            disabled={!canUndo}
            onClick={onUndo}
            aria-label="Undo"
            style={{ color: canUndo ? '#FFFFFF' : 'rgba(255,255,255,0.4)' }}
          />
        </Tooltip>

        <Tooltip content="Redo (Ctrl+Y)" relationship="label">
          <Button
            appearance="subtle"
            size="small"
            icon={<ArrowRedo20Regular />}
            disabled={!canRedo}
            onClick={onRedo}
            aria-label="Redo"
            style={{ color: canRedo ? '#FFFFFF' : 'rgba(255,255,255,0.4)' }}
          />
        </Tooltip>
      </div>
    </header>
  );
};
