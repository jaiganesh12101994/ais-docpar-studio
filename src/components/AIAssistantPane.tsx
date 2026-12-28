import React, { useState } from 'react';
import { Button, Divider, Spinner, Textarea } from '@fluentui/react-components';
import {
  Checkmark16Regular,
  Dismiss16Regular,
  Send16Regular,
  Settings16Regular,
  Sparkle20Regular,
} from '@fluentui/react-icons';
import type {
  AIAssistAction,
  AIAssistResult,
  AIAuthMode,
  AIProviderId,
  AlignedBlock,
} from '../types/document';

interface AIAssistantPaneProps {
  activeBlock: AlignedBlock | null;
  activeSegmentIndex: number;
  provider: AIProviderId;
  authMode: AIAuthMode;
  model: string;
  loading: boolean;
  error: string | null;
  fallbackAvailable: boolean;
  results: AIAssistResult[];
  onRunAction: (action: AIAssistAction, customPrompt?: string) => void;
  onRunWithGeminiFallback: () => void;
  onApplySuggestion: (side: 'ta' | 'en', text: string) => void;
  onOpenProviderSettings: () => void;
  onClose: () => void;
}

const PROVIDER_NAMES: Record<AIProviderId, string> = {
  gemini: 'Google Gemini',
  claude: 'Anthropic Claude',
  chatgpt: 'OpenAI ChatGPT',
};

const AUTH_NAMES: Record<AIProviderId, Record<AIAuthMode, string>> = {
  gemini: { api_key: 'Server API Key', subscription_cli: 'Antigravity CLI' },
  claude: { api_key: 'Server API Key', subscription_cli: 'Claude SDK CLI' },
  chatgpt: { api_key: 'Server API Key', subscription_cli: 'Codex CLI' },
};

export const AIAssistantPane: React.FC<AIAssistantPaneProps> = ({
  activeBlock,
  activeSegmentIndex,
  provider,
  authMode,
  model,
  loading,
  error,
  fallbackAvailable,
  results,
  onRunAction,
  onRunWithGeminiFallback,
  onApplySuggestion,
  onOpenProviderSettings,
  onClose,
}) => {
  const [promptInput, setPromptInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = promptInput.trim();
    if (!trimmed || loading) return;
    onRunAction('custom_chat', trimmed);
    setPromptInput('');
  };

  return (
    <aside
      aria-label="AI Bilingual Review Assistant"
      className="no-print w-[328px] shrink-0 bg-[#FAF9F8] dark:bg-[#222222] border-l border-[#E1DFDD] dark:border-[#3D3D3D] flex flex-col h-full overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#EDEBE9] dark:border-[#333333] bg-white dark:bg-[#262626]">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkle20Regular className="text-[#185ABD] dark:text-[#6CB4FF] shrink-0" />
          <h2 className="text-xs font-semibold text-[#242424] dark:text-[#F3F2F1] truncate">
            Bilingual AI Assistant
          </h2>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button
            size="small"
            appearance="subtle"
            icon={<Settings16Regular />}
            onClick={onOpenProviderSettings}
            aria-label="Configure AI Engine"
          >
            Engines
          </Button>
          <Button
            size="small"
            appearance="subtle"
            icon={<Dismiss16Regular />}
            onClick={onClose}
            aria-label="Close AI Assistant"
          />
        </div>
      </div>

      {/* Active Provider Info Strip */}
      <div className="px-3.5 py-2 border-b border-[#EDEBE9] dark:border-[#333333] text-[11px] text-[#605E5C] dark:text-[#B3B0AD] flex items-center justify-between gap-2">
        <span className="truncate">
          {PROVIDER_NAMES[provider]} · {AUTH_NAMES[provider][authMode]}
        </span>
        <span className="font-mono text-[10px] truncate max-w-[130px]">{model}</span>
      </div>

      {/* Active Segment Quick Actions */}
      <div className="p-3 border-b border-[#EDEBE9] dark:border-[#333333] space-y-2.5">
        <div className="text-[11px] text-[#605E5C] dark:text-[#A19F9D]">
          Active target:{' '}
          <strong className="text-[#242424] dark:text-[#F3F2F1]">
            Segment #{activeSegmentIndex + 1}
          </strong>{' '}
          ({activeBlock?.type ?? 'none'})
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <Button
            size="small"
            appearance="primary"
            disabled={loading || !activeBlock}
            onClick={() => onRunAction('qa_check')}
            className="whitespace-nowrap"
          >
            QA Accuracy Check
          </Button>
          <Button
            size="small"
            appearance="outline"
            disabled={loading || !activeBlock}
            onClick={() => onRunAction('polish_both')}
            className="whitespace-nowrap"
          >
            Polish Both Sides
          </Button>
          <Button
            size="small"
            appearance="outline"
            disabled={loading || !activeBlock}
            onClick={() => onRunAction('translate_ta_to_en')}
            className="whitespace-nowrap"
          >
            Tamil → English
          </Button>
          <Button
            size="small"
            appearance="outline"
            disabled={loading || !activeBlock}
            onClick={() => onRunAction('translate_en_to_ta')}
            className="whitespace-nowrap"
          >
            English → Tamil
          </Button>
        </div>

        <Button
          size="small"
          appearance="subtle"
          disabled={loading}
          onClick={() => onRunAction('terminology_audit')}
          style={{ width: '100%' }}
        >
          Audit Full Document Terminology
        </Button>
      </div>

      {/* Results & Conversation Feed */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {loading && (
          <div className="flex items-center gap-2.5 p-3 rounded-[6px] bg-white dark:bg-[#292929] border border-[#E1DFDD] dark:border-[#3D3D3D] text-xs text-[#605E5C] dark:text-[#C8C6C4]">
            <Spinner size="tiny" />
            <span>Analyzing Tamil &amp; English segment with {PROVIDER_NAMES[provider]}...</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3 rounded-[6px] bg-[#FDE7E9] dark:bg-[#3A2022] border border-[#F1BBBC] dark:border-[#6E3538] text-xs text-[#A4262C] dark:text-[#FFB3B8] space-y-2"
          >
            <div className="font-semibold">Provider Notice</div>
            <p className="leading-relaxed">{error}</p>
            <div className="flex items-center gap-2 pt-1">
              {fallbackAvailable && (provider !== 'gemini' || authMode !== 'api_key') && (
                <Button size="small" appearance="primary" onClick={onRunWithGeminiFallback}>
                  Run with Gemini API
                </Button>
              )}
              <Button size="small" appearance="outline" onClick={onOpenProviderSettings}>
                Engine Settings
              </Button>
            </div>
          </div>
        )}

        {results.length === 0 && !loading && !error && (
          <div className="py-8 px-3 text-center space-y-2">
            <p className="text-xs font-medium text-[#323130] dark:text-[#E1DFDD]">
              Ready for Bilingual Review
            </p>
            <p className="text-xs text-[#605E5C] dark:text-[#A19F9D] leading-relaxed">
              Select any paragraph or table in the split-screen editor and run a QA Check,
              direction translation, or terminology audit across Tamil and English.
            </p>
          </div>
        )}

        {results.map((res, idx) => (
          <div
            key={`${res.timestamp}-${idx}`}
            className="p-3 rounded-[6px] bg-white dark:bg-[#292929] border border-[#E1DFDD] dark:border-[#3D3D3D] space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between text-[11px] text-[#605E5C] dark:text-[#A19F9D]">
              <span className="font-medium text-[#185ABD] dark:text-[#6CB4FF]">
                {res.action.replace(/_/g, ' ')}
              </span>
              <span className="font-mono text-[10px]">{res.model}</span>
            </div>

            <p className="text-[#242424] dark:text-[#F3F2F1] leading-relaxed">{res.summary}</p>

            {res.issues && res.issues.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-semibold text-[#605E5C] dark:text-[#B3B0AD]">
                  Review Findings
                </div>
                {res.issues.map((issue, i) => (
                  <div
                    key={i}
                    className="p-2 rounded-[4px] bg-[#FAF9F8] dark:bg-[#202020] border border-[#EDEBE9] dark:border-[#383838]"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold mb-0.5">
                      <span
                        className={
                          issue.severity === 'critical'
                            ? 'text-[#C50F1F] dark:text-[#FF99A4]'
                            : issue.severity === 'warning'
                              ? 'text-[#B45309] dark:text-[#FBBF24]'
                              : 'text-[#185ABD] dark:text-[#6CB4FF]'
                        }
                      >
                        [{issue.severity.toUpperCase()}]
                      </span>
                      <span className="text-[#323130] dark:text-[#E1DFDD]">{issue.category}</span>
                    </div>
                    <p className="text-[#484644] dark:text-[#C8C6C4] leading-snug">
                      {issue.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {res.suggestedTamil && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#323130] dark:text-[#E1DFDD]">
                    Suggested Tamil
                  </span>
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<Checkmark16Regular />}
                    onClick={() => onApplySuggestion('ta', res.suggestedTamil!)}
                  >
                    Apply to Tamil
                  </Button>
                </div>
                <div className="p-2 rounded-[4px] bg-[#F3F6FC] dark:bg-[#1E2B3A] font-tamil text-[#1F2328] dark:text-[#F3F2F1] leading-relaxed">
                  {res.suggestedTamil}
                </div>
              </div>
            )}

            {res.suggestedEnglish && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#323130] dark:text-[#E1DFDD]">
                    Suggested English
                  </span>
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<Checkmark16Regular />}
                    onClick={() => onApplySuggestion('en', res.suggestedEnglish!)}
                  >
                    Apply to English
                  </Button>
                </div>
                <div className="p-2 rounded-[4px] bg-[#F3F6FC] dark:bg-[#1E2B3A] text-[#1F2328] dark:text-[#F3F2F1] leading-relaxed">
                  {res.suggestedEnglish}
                </div>
              </div>
            )}

            {res.glossary && res.glossary.length > 0 && (
              <div className="space-y-1 pt-1">
                <Divider />
                <div className="text-[11px] font-semibold text-[#323130] dark:text-[#E1DFDD] pt-1">
                  Terminology Pairs
                </div>
                <div className="space-y-1">
                  {res.glossary.map((term, i) => (
                    <div
                      key={i}
                      className="flex flex-col p-1.5 rounded-[4px] bg-[#FAF9F8] dark:bg-[#202020] border border-[#EDEBE9] dark:border-[#383838]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-tamil font-medium text-[#1F2328] dark:text-white">
                          {term.tamil}
                        </span>
                        <span className="text-[#185ABD] dark:text-[#6CB4FF] font-medium">
                          {term.english}
                        </span>
                      </div>
                      {term.note && (
                        <span className="text-[11px] text-[#605E5C] dark:text-[#A19F9D] mt-0.5">
                          {term.note}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Custom Prompt Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-[#E1DFDD] dark:border-[#3D3D3D] bg-white dark:bg-[#262626] space-y-2"
      >
        <Textarea
          size="small"
          resize="none"
          rows={2}
          value={promptInput}
          onChange={(_, data) => setPromptInput(data.value)}
          placeholder="Ask AI to refine tone, verify legal phrasing, or compare clauses..."
          aria-label="Ask bilingual AI assistant"
          style={{ width: '100%' }}
        />
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-[#605E5C] dark:text-[#A19F9D]">
            Context: Active segment + outline
          </span>
          <Button
            type="submit"
            size="small"
            appearance="primary"
            icon={<Send16Regular />}
            aria-label="Ask AI"
            disabled={loading || !promptInput.trim()}
          >
            Ask AI
          </Button>
        </div>
      </form>
    </aside>
  );
};
