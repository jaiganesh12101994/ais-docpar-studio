import React, { useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Divider,
  Spinner,
} from '@fluentui/react-components';
import {
  ArrowSync16Regular,
  CheckmarkCircle16Regular,
  Info16Regular,
  Key16Regular,
  PersonAccounts20Regular,
  WindowConsole20Regular,
} from '@fluentui/react-icons';
import type { AIAuthMode, AIProviderId, ProviderStatus } from '../types/document';

interface ProviderSettingsDialogProps {
  open: boolean;
  providers: ProviderStatus[];
  loadingProviders: boolean;
  selectedProvider: AIProviderId;
  selectedAuthMode: AIAuthMode;
  selectedModel: string;
  onSelectConfig: (provider: AIProviderId, authMode: AIAuthMode, model: string) => void;
  onRefreshProviders: (force?: boolean) => void;
  onClose: () => void;
}

export const ProviderSettingsDialog: React.FC<ProviderSettingsDialogProps> = ({
  open,
  providers,
  loadingProviders,
  selectedProvider,
  selectedAuthMode,
  selectedModel,
  onSelectConfig,
  onRefreshProviders,
  onClose,
}) => {
  const [loginPending, setLoginPending] = useState(false);
  const [loginNotice, setLoginNotice] = useState<{
    message: string;
    authUrl?: string;
    deviceCode?: string;
    isError?: boolean;
  } | null>(null);

  const activeSpec =
    providers.find((p) => p.id === selectedProvider) ?? providers[0] ?? null;

  const pickValidModel = (p: ProviderStatus, mode: AIAuthMode, currentModel: string) => {
    const validModels = p.models.filter(
      (m) => m.authMode === 'both' || m.authMode === mode
    );
    return validModels.some((m) => m.id === currentModel)
      ? currentModel
      : validModels[0]?.id ?? p.defaultModel;
  };

  const handleProviderPick = (p: ProviderStatus) => {
    setLoginNotice(null);
    onSelectConfig(p.id, selectedAuthMode, pickValidModel(p, selectedAuthMode, selectedModel));
  };

  const handleAuthPick = (mode: AIAuthMode) => {
    if (!activeSpec) return;
    setLoginNotice(null);
    onSelectConfig(activeSpec.id, mode, pickValidModel(activeSpec, mode, selectedModel));
  };

  const handleTriggerLogin = async (method: 'browser' | 'device_auth' = 'browser') => {
    if (!activeSpec) return;
    setLoginPending(true);
    setLoginNotice(null);
    try {
      const res = await fetch('/api/ai/providers/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: activeSpec.id, method }),
      });
      const data = (await res.json()) as {
        message?: string;
        authUrl?: string;
        deviceCode?: string;
        error?: string;
      };
      if (!res.ok) {
        setLoginNotice({
          message: data.error || 'Unable to launch subscription sign-in.',
          isError: true,
        });
        return;
      }
      setLoginNotice({
        message: data.message || 'Sign-in started.',
        authUrl: data.authUrl,
        deviceCode: data.deviceCode,
      });
    } catch (err) {
      setLoginNotice({
        message: err instanceof Error ? err.message : 'Failed to start subscription login.',
        isError: true,
      });
    } finally {
      setLoginPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(_, data) => !data.open && onClose()}>
      <DialogSurface style={{ maxWidth: 680, width: '94vw' }}>
        <DialogBody>
          <DialogTitle>AI Engine &amp; Subscription Login Settings</DialogTitle>
          <DialogContent>
            <div className="space-y-4 pt-2 text-xs">
              <p className="text-[#605E5C] dark:text-[#C8C6C4] leading-relaxed">
                Choose between server-side API Key mode (managed securely via server environment
                secrets) or Subscription Login mode via bundled Claude Agent SDK (
                <code className="font-mono">claude</code>), bundled OpenAI Codex CLI (
                <code className="font-mono">codex</code>), and Antigravity CLI (
                <code className="font-mono">agy</code>).
              </p>

              {/* Provider Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {loadingProviders && providers.length === 0 ? (
                  <div className="col-span-3 py-6 flex items-center justify-center gap-2">
                    <Spinner size="small" />
                    <span>Detecting server keys and local CLI sessions...</span>
                  </div>
                ) : (
                  providers.map((p) => {
                    const isSelected = p.id === selectedProvider;
                    const cliBadge = !p.cliInstalled
                      ? 'CLI needed'
                      : p.cliAuthenticated
                        ? `${p.cliBundled ? 'Bundled' : 'Detected'} · Signed in`
                        : `${p.cliBundled ? 'Bundled' : 'Detected'} · Sign in needed`;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleProviderPick(p)}
                        className={`text-left p-3 rounded-[6px] border transition-colors cursor-pointer space-y-1.5 ${
                          isSelected
                            ? 'border-[#185ABD] bg-[#EBF3FC] dark:bg-[#1E3A5F] dark:border-[#6CB4FF]'
                            : 'border-[#E1DFDD] dark:border-[#3D3D3D] hover:bg-[#FAF9F8] dark:hover:bg-[#2C2C2C]'
                        }`}
                      >
                        <div className="font-semibold text-sm text-[#242424] dark:text-white">
                          {p.name}
                        </div>
                        <div className="text-[11px] text-[#605E5C] dark:text-[#B3B0AD]">
                          API: {p.apiKeyConfigured ? 'Ready on server' : 'Not set'}
                        </div>
                        <div
                          className={`text-[11px] font-medium ${
                            p.cliInstalled && p.cliAuthenticated
                              ? 'text-[#107C10] dark:text-[#6CCB5F]'
                              : p.cliInstalled
                                ? 'text-[#B45309] dark:text-[#FBBF24]'
                                : 'text-[#605E5C] dark:text-[#B3B0AD]'
                          }`}
                        >
                          {p.cliToolName}: {cliBadge}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {activeSpec && (
                <>
                  <Divider />

                  {/* Auth Mode Selector */}
                  <div className="space-y-2">
                    <div className="font-semibold text-[#242424] dark:text-white">
                      Authentication Method for {activeSpec.name}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Server API Key Mode */}
                      <button
                        type="button"
                        onClick={() => handleAuthPick('api_key')}
                        className={`text-left p-3 rounded-[6px] border transition-colors cursor-pointer space-y-1 ${
                          selectedAuthMode === 'api_key'
                            ? 'border-[#185ABD] bg-[#EBF3FC] dark:bg-[#1E3A5F] dark:border-[#6CB4FF]'
                            : 'border-[#E1DFDD] dark:border-[#3D3D3D] hover:bg-[#FAF9F8] dark:hover:bg-[#2C2C2C]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-semibold text-[#242424] dark:text-white">
                          <Key16Regular />
                          <span>Server API Key</span>
                        </div>
                        <p className="text-[11px] text-[#605E5C] dark:text-[#C8C6C4]">
                          Reads <code className="font-mono">{activeSpec.envVarName}</code> strictly
                          on the backend proxy. Keys are never stored or entered in the browser.
                        </p>
                        <div className="flex items-center gap-1 text-[11px] pt-1 font-medium">
                          {activeSpec.apiKeyConfigured ? (
                            <>
                              <CheckmarkCircle16Regular className="text-[#107C10] dark:text-[#6CCB5F]" />
                              <span className="text-[#107C10] dark:text-[#6CCB5F]">
                                Configured on server
                              </span>
                            </>
                          ) : (
                            <>
                              <Info16Regular className="text-[#B45309] dark:text-[#FBBF24]" />
                              <span className="text-[#B45309] dark:text-[#FBBF24]">
                                Set {activeSpec.envVarName} in Settings &gt; Secrets
                              </span>
                            </>
                          )}
                        </div>
                      </button>

                      {/* Subscription Login CLI/SDK Mode */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => handleAuthPick('subscription_cli')}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleAuthPick('subscription_cli');
                          }
                        }}
                        className={`text-left p-3 rounded-[6px] border transition-colors cursor-pointer space-y-1.5 ${
                          selectedAuthMode === 'subscription_cli'
                            ? 'border-[#185ABD] bg-[#EBF3FC] dark:bg-[#1E3A5F] dark:border-[#6CB4FF]'
                            : 'border-[#E1DFDD] dark:border-[#3D3D3D] hover:bg-[#FAF9F8] dark:hover:bg-[#2C2C2C]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-semibold text-[#242424] dark:text-white">
                          <WindowConsole20Regular />
                          <span>Subscription Login ({activeSpec.cliToolName})</span>
                        </div>
                        <p className="text-[11px] text-[#605E5C] dark:text-[#C8C6C4]">
                          Routes prompts via your authenticated subscription session using{' '}
                          <code className="font-mono">{activeSpec.cliLoginCommand}</code>.
                        </p>
                        <div className="flex items-center gap-1 text-[11px] pt-0.5 font-medium">
                          {activeSpec.cliInstalled ? (
                            activeSpec.cliAuthenticated ? (
                              <>
                                <CheckmarkCircle16Regular className="text-[#107C10] dark:text-[#6CCB5F] shrink-0" />
                                <span className="text-[#107C10] dark:text-[#6CCB5F]">
                                  {activeSpec.cliBundled ? 'Bundled' : 'Detected'} ({activeSpec.cliVersion}) ·{' '}
                                  {activeSpec.cliAccountLabel || 'Signed in'}
                                </span>
                              </>
                            ) : (
                              <>
                                <Info16Regular className="text-[#B45309] dark:text-[#FBBF24] shrink-0" />
                                <span className="text-[#B45309] dark:text-[#FBBF24]">
                                  {activeSpec.cliBundled ? 'Bundled' : 'Detected'} ({activeSpec.cliVersion}) · Not signed in
                                </span>
                              </>
                            )
                          ) : (
                            <>
                              <Info16Regular className="text-[#605E5C] dark:text-[#A19F9D] shrink-0" />
                              <span className="text-[#605E5C] dark:text-[#A19F9D]">
                                Binary <code className="font-mono">{activeSpec.cliBinary}</code> not
                                found on host
                              </span>
                            </>
                          )}
                        </div>

                        {activeSpec.cliInstalled && activeSpec.id !== 'gemini' && (
                          <div
                            className="flex flex-wrap items-center gap-1.5 pt-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Button
                              size="small"
                              appearance={activeSpec.cliAuthenticated ? 'outline' : 'primary'}
                              icon={<PersonAccounts20Regular />}
                              disabled={loginPending}
                              onClick={() => void handleTriggerLogin('browser')}
                            >
                              {activeSpec.cliAuthenticated ? 'Switch / Re-login' : 'Sign In via Browser'}
                            </Button>
                            {activeSpec.id === 'chatgpt' && (
                              <Button
                                size="small"
                                appearance="subtle"
                                disabled={loginPending}
                                onClick={() => void handleTriggerLogin('device_auth')}
                              >
                                Device Code
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {loginNotice && (
                      <div
                        role="status"
                        className={`p-2.5 rounded-[6px] border text-[11px] space-y-1 ${
                          loginNotice.isError
                            ? 'bg-[#FDE7E9] dark:bg-[#3A2022] border-[#F1BBBC] dark:border-[#6E3538] text-[#A4262C] dark:text-[#FFB3B8]'
                            : 'bg-[#EBF3FC] dark:bg-[#1E3A5F] border-[#C7E0F4] dark:border-[#2B527E] text-[#103F91] dark:text-[#D0E6FF]'
                        }`}
                      >
                        <div>{loginNotice.message}</div>
                        {loginNotice.authUrl && (
                          <div>
                            Auth URL:{' '}
                            <a
                              href={loginNotice.authUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="underline font-mono break-all"
                            >
                              {loginNotice.authUrl}
                            </a>
                          </div>
                        )}
                        {loginNotice.deviceCode && (
                          <div>
                            One-time code:{' '}
                            <code className="font-mono font-semibold">{loginNotice.deviceCode}</code>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Model Picker */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                    <label
                      htmlFor="ai-model-select"
                      className="font-semibold text-[#242424] dark:text-white"
                    >
                      Active Model
                    </label>
                    <select
                      id="ai-model-select"
                      value={selectedModel}
                      onChange={(e) =>
                        onSelectConfig(activeSpec.id, selectedAuthMode, e.target.value)
                      }
                      className="h-8 px-2.5 text-xs rounded-[4px] border border-[#D1D1D1] dark:border-[#4A4A4A] bg-white dark:bg-[#1F1F1F] text-[#242424] dark:text-white min-w-[260px]"
                    >
                      {activeSpec.models
                        .filter(
                          (m) => m.authMode === 'both' || m.authMode === selectedAuthMode
                        )
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                    </select>
                  </div>
                </>
              )}
            </div>
          </DialogContent>
          <DialogActions>
            <Button
              appearance="subtle"
              icon={<ArrowSync16Regular />}
              onClick={() => onRefreshProviders(true)}
              disabled={loadingProviders}
            >
              Re-scan CLIs
            </Button>
            <Button appearance="primary" onClick={onClose}>
              Done
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
};
