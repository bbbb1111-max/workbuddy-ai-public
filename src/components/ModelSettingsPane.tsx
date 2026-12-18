import React, { useState } from 'react';
import {
  Pencil,
  Link2,
  Trash2,
  Info,
  X,
  Eye,
  EyeOff,
  ArrowUpRight,
  Cloud,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Radar,
  Check,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { ApiFormat, AppSettings, CustomModelEntry, VendorPreset } from '../types';
import {
  inferModelFamily,
  inferSupportsThinking,
  VENDOR_PRESETS,
} from '../data/defaults';
import { bridge } from '../services/bridge';
import {
  CONTEXT_WINDOW_PRESETS,
  formatWindowLabel,
  inferModelContextLimits,
  MAX_OUTPUT_PRESETS,
} from '../utils/tokens';
import { ModelFamilyIcon } from './ModelIcons';
import { DarkSelect } from './DarkSelect';

interface ModelSettingsPaneProps {
  models: CustomModelEntry[];
  settings: AppSettings;
  modelsJsonPath?: string;
  onModelsChanged: (nextModels: CustomModelEntry[], selectModelId?: string) => void;
  onUpdateSettings: (next: AppSettings) => void;
  onDetectLocalModels: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

interface AddEditModelModalProps {
  editing: CustomModelEntry | null;
  onSaveSingle: (entry: CustomModelEntry) => Promise<void>;
  onSaveBatch: (entries: CustomModelEntry[]) => Promise<void>;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

const AddEditModelModal: React.FC<AddEditModelModalProps> = ({
  editing,
  onSaveSingle,
  onSaveBatch,
  onClose,
  onShowToast,
}) => {
  const initialVendor =
    VENDOR_PRESETS.find((v) => v.id === editing?.vendorId) || VENDOR_PRESETS[0];

  const [vendorId, setVendorId] = useState<string>(initialVendor.id);
  const [apiFormat, setApiFormat] = useState<ApiFormat>(
    editing?.apiFormat || initialVendor.apiFormat || 'openai'
  );
  const [baseUrl, setBaseUrl] = useState<string>(editing?.baseUrl ?? initialVendor.baseUrl);
  const [apiKey, setApiKey] = useState<string>(editing?.apiKey ?? '');
  const [showKey, setShowKey] = useState(false);

  const initialModelId = editing?.modelId ?? initialVendor.suggestedModels[0] ?? '';
  const inferredLimits = inferModelContextLimits(initialModelId, initialVendor.id);

  const [modelId, setModelId] = useState<string>(initialModelId);
  const [displayName, setDisplayName] = useState<string>(editing?.displayName ?? '');
  const [supportsThinking, setSupportsThinking] = useState<boolean>(
    editing?.supportsThinking ?? inferSupportsThinking(initialModelId, initialVendor.id)
  );
  const [supportsTools, setSupportsTools] = useState<boolean>(editing?.supportsTools ?? true);
  const [capabilitiesTouched, setCapabilitiesTouched] = useState<boolean>(Boolean(editing));

  const [contextWindow, setContextWindow] = useState<number>(
    editing?.contextWindow && editing.contextWindow >= 2048
      ? editing.contextWindow
      : inferredLimits.contextWindow
  );
  const [maxOutputTokens, setMaxOutputTokens] = useState<number>(
    typeof editing?.maxOutputTokens === 'number'
      ? editing.maxOutputTokens === 0
        ? 0
        : editing.maxOutputTokens >= 256
        ? editing.maxOutputTokens
        : inferredLimits.maxOutputTokens
      : inferredLimits.maxOutputTokens
  );
  const [limitsTouched, setLimitsTouched] = useState<boolean>(Boolean(editing?.contextWindow));
  const [manualModelInput, setManualModelInput] = useState<boolean>(
    initialVendor.id === 'custom' ||
      initialVendor.suggestedModels.length === 0 ||
      Boolean(editing && !initialVendor.suggestedModels.includes(editing.modelId))
  );
  const [showBaseUrlEditor, setShowBaseUrlEditor] = useState<boolean>(
    initialVendor.id === 'custom' ||
      Boolean(editing && editing.baseUrl !== initialVendor.baseUrl)
  );

  const [remoteModels, setRemoteModels] = useState<string[]>([]);
  const [remoteFetched, setRemoteFetched] = useState(false);
  const [batchSelected, setBatchSelected] = useState<string[]>([]);
  const [batchFilter, setBatchFilter] = useState('');
  const [batchMode, setBatchMode] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const currentVendor: VendorPreset =
    VENDOR_PRESETS.find((v) => v.id === vendorId) || VENDOR_PRESETS[0];

  const modelChoices =
    remoteFetched && remoteModels.length > 0
      ? remoteModels
      : Array.from(
          new Set([...currentVendor.suggestedModels, ...(modelId ? [modelId] : [])])
        ).filter(Boolean);

  const applyModelIdChange = (nextModelId: string, nextVendorId = vendorId) => {
    setModelId(nextModelId);
    if (!limitsTouched) {
      const nextLimits = inferModelContextLimits(nextModelId, nextVendorId);
      setContextWindow(nextLimits.contextWindow);
      setMaxOutputTokens(nextLimits.maxOutputTokens);
    }
    if (!capabilitiesTouched) {
      setSupportsThinking(inferSupportsThinking(nextModelId, nextVendorId));
    }
  };

  const handleVendorChange = (nextVendorId: string) => {
    const found = VENDOR_PRESETS.find((v) => v.id === nextVendorId) || VENDOR_PRESETS[0];
    setVendorId(found.id);
    setApiFormat(found.apiFormat);
    setBaseUrl(found.baseUrl);
    setRemoteModels([]);
    setRemoteFetched(false);
    setBatchSelected([]);
    setBatchMode(false);
    setTestResult(null);
    setShowBaseUrlEditor(found.id === 'custom');
    setManualModelInput(found.suggestedModels.length === 0);
    const nextModel = found.suggestedModels[0] || '';
    setModelId(nextModel);
    if (!limitsTouched) {
      const nextLimits = inferModelContextLimits(nextModel, found.id);
      setContextWindow(nextLimits.contextWindow);
      setMaxOutputTokens(nextLimits.maxOutputTokens);
    }
    if (!capabilitiesTouched) {
      setSupportsThinking(inferSupportsThinking(nextModel, found.id));
    }
  };

  const handleTest = async () => {
    if (!baseUrl.trim()) {
      setTestResult({ ok: false, message: '请先填写 API Base URL' });
      return;
    }
    const probeModel =
      (batchMode && batchSelected[0]) ||
      modelId.trim() ||
      currentVendor.suggestedModels[0] ||
      '';
    if (!probeModel) {
      setTestResult({ ok: false, message: '请先填写、选择或拉取一个模型 ID' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await bridge.testConnection({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        model: probeModel,
        apiFormat,
        modelConfigId: editing?.id,
      });
      setTestResult({ ok: res.ok, message: res.message });
    } catch (e: unknown) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : '测试失败' });
    } finally {
      setTesting(false);
    }
  };

  const handleFetchRemote = async () => {
    if (!baseUrl.trim()) {
      setTestResult({ ok: false, message: '请先填写 API Base URL' });
      return;
    }
    setFetchingModels(true);
    setTestResult(null);
    try {
      const res = await bridge.fetchModels({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        apiFormat,
      });
      if (!res.ok) {
        setTestResult({ ok: false, message: res.message });
      } else {
        setRemoteModels(res.models);
        setRemoteFetched(true);
        if (res.models.length > 0) {
          if (!res.models.includes(modelId.trim())) {
            applyModelIdChange(res.models[0], vendorId);
          }
          setManualModelInput(false);
          if (!editing && res.models.length > 1) {
            setBatchSelected([res.models[0]]);
            setBatchMode(true);
          }
        }
        onShowToast(res.message);
      }
    } catch (e: unknown) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : '拉取失败' });
    } finally {
      setFetchingModels(false);
    }
  };

  const toggleBatchModel = (m: string) => {
    setBatchSelected((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]
    );
  };

  const handleSubmit = async () => {
    if (!baseUrl.trim()) {
      setTestResult({ ok: false, message: '请填写有效的 API Base URL' });
      return;
    }
    if (currentVendor.requiresKey && !apiKey.trim()) {
      setTestResult({ ok: false, message: '请填写 API Key（本地 Ollama / LM Studio 可留空）' });
      return;
    }

    if (!editing && batchMode && batchSelected.length > 0) {
      setSaving(true);
      try {
        const now = Date.now();
        const entries: CustomModelEntry[] = batchSelected.map((mId, idx) => {
          const lim = inferModelContextLimits(mId, currentVendor.id);
          return {
            id: `cm-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
            modelId: mId,
            displayName: mId,
            vendorId: currentVendor.id,
            vendorName: currentVendor.shortName,
            baseUrl: baseUrl.trim(),
            apiKey: apiKey.trim(),
            apiFormat,
            supportsThinking: inferSupportsThinking(mId, currentVendor.id),
            supportsTools,
            contextWindow: limitsTouched ? contextWindow : lim.contextWindow,
            maxOutputTokens: limitsTouched ? maxOutputTokens : lim.maxOutputTokens,
            source: 'manual',
          };
        });
        await onSaveBatch(entries);
      } finally {
        setSaving(false);
      }
      return;
    }

    const finalModelId = modelId.trim();
    if (!finalModelId) {
      setTestResult({ ok: false, message: '请选择或手动输入模型 ID' });
      return;
    }

    setSaving(true);
    try {
      await onSaveSingle({
        id: editing?.id || `cm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        modelId: finalModelId,
        displayName: displayName.trim() || finalModelId,
        vendorId: currentVendor.id,
        vendorName: currentVendor.shortName,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        apiFormat,
        supportsThinking,
        supportsTools,
        contextWindow: Math.max(2048, Number(contextWindow) || inferredLimits.contextWindow),
        maxOutputTokens:
          Number(maxOutputTokens) === 0
            ? 0
            : Math.max(256, Number(maxOutputTokens) || inferredLimits.maxOutputTokens),
        source: editing?.source || 'manual',
      });
    } finally {
      setSaving(false);
    }
  };

  const filteredBatchModels = remoteModels.filter((m) =>
    m.toLowerCase().includes(batchFilter.trim().toLowerCase())
  );

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-[580px] max-w-[94vw] max-h-[88vh] flex flex-col rounded-[14px] bg-[#1c1c1e] border border-white/[0.09] text-[var(--text-primary)] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        <div className="px-6 pt-5 pb-4 flex items-center justify-between shrink-0 border-b border-white/[0.06]">
          <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
            {editing ? '编辑模型配置' : '接入模型服务'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭添加模型弹窗"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.07] transition-colors active:scale-[0.95]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4 overflow-y-auto flex-1">
          {/* Vendor + Protocol */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[13px] text-[var(--text-secondary)]">
                供应商与接口协议
              </label>
              <button
                type="button"
                onClick={() => bridge.openExternal(currentVendor.docsUrl)}
                className="inline-flex items-center gap-0.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                <span>官方文档</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <DarkSelect
                  value={vendorId}
                  onChange={handleVendorChange}
                  leadingIcon={<Cloud className="w-4 h-4 text-[#38bdf8]" />}
                  options={VENDOR_PRESETS.map((v) => ({
                    value: v.id,
                    label: v.label,
                    subLabel: v.baseUrl || '手动填写 Base URL',
                  }))}
                  buttonClassName="!bg-[#232326] hover:!bg-[#27272b] !border-white/[0.1]"
                />
              </div>
              <DarkSelect
                size="sm"
                value={apiFormat}
                onChange={(v) => setApiFormat(v as ApiFormat)}
                className="w-[126px] shrink-0"
                buttonClassName="!h-10 !bg-[#232326] hover:!bg-[#27272b] !border-white/[0.1]"
                options={[
                  { value: 'openai', label: 'OpenAI 协议' },
                  { value: 'anthropic', label: 'Anthropic 协议' },
                ]}
              />
            </div>

            <div className="mt-1.5 flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
              <span className="font-mono truncate max-w-[390px]">
                {baseUrl || '请填写 API Base URL'}
              </span>
              <button
                type="button"
                onClick={() => setShowBaseUrlEditor((v) => !v)}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 ml-2"
              >
                {showBaseUrlEditor ? '收起地址' : '自定义地址'}
              </button>
            </div>

            {currentVendor.modelIdHint && (
              <div className="mt-1.5 text-[11px] text-amber-300/80 leading-relaxed">
                提示：{currentVendor.modelIdHint}
              </div>
            )}

            {showBaseUrlEditor && (
              <input
                value={baseUrl}
                onChange={(e) => {
                  setBaseUrl(e.target.value);
                  if (remoteFetched) {
                    setRemoteFetched(false);
                    setRemoteModels([]);
                    setBatchMode(false);
                    setBatchSelected([]);
                  }
                }}
                placeholder={
                  apiFormat === 'anthropic'
                    ? 'https://api.anthropic.com/v1'
                    : 'https://api.deepseek.com/v1'
                }
                className="mt-2 w-full h-9 px-3 rounded-lg bg-[#161618] border border-white/[0.1] text-[12.5px] font-mono text-[var(--text-primary)] placeholder-[var(--text-muted)]"
              />
            )}
          </div>

          {/* API Key */}
          <div>
            <label className="block text-[13px] text-[var(--text-secondary)] mb-2">API Key</label>
            <div className="flex items-center gap-2.5">
              <div className="relative flex-1">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={
                    currentVendor.requiresKey
                      ? '输入你的 API Key'
                      : '本地服务可留空'
                  }
                  className="w-full h-10 pl-3.5 pr-10 rounded-lg bg-[#232326] border border-white/[0.1] text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)] font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  title={showKey ? '隐藏 API Key' : '显示 API Key'}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] absolute right-1.5 top-1/2 -translate-y-1/2 transition-colors"
                >
                  {showKey ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="button"
                onClick={handleTest}
                disabled={testing}
                className="h-10 px-4 rounded-lg bg-[#26262a] hover:bg-[#2f2f35] border border-white/[0.1] text-[13px] text-[var(--text-primary)] transition-colors active:scale-[0.97] disabled:opacity-50 flex items-center gap-1.5 shrink-0"
              >
                {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>测试连通</span>
              </button>
            </div>

            {testResult && (
              <div
                className={`mt-2.5 px-3 py-2 rounded-lg text-[12px] flex items-center gap-2 ${
                  testResult.ok
                    ? 'bg-[var(--accent-mint-soft)] text-[var(--accent-mint)]'
                    : 'bg-red-500/10 text-[var(--accent-danger)]'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="break-all">{testResult.message}</span>
              </div>
            )}
          </div>

          {/* Model ID (Single or Batch Import from Remote) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <label className="text-[13px] text-[var(--text-secondary)]">
                  模型 ID {batchMode ? `（已勾 ${batchSelected.length} 个）` : ''}
                </label>
                {remoteFetched && remoteModels.length > 0 && (
                  <span className="px-1.5 py-[1px] rounded bg-[var(--accent-mint-soft)] text-[10.5px] text-[var(--accent-mint)] tabular-nums">
                    实测 {remoteModels.length} 个
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-[12px]">
                <button
                  type="button"
                  onClick={handleFetchRemote}
                  disabled={fetchingModels}
                  className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${fetchingModels ? 'animate-spin' : ''}`} />
                  <span>拉取远端列表</span>
                </button>
                {!editing && remoteFetched && remoteModels.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setBatchMode((v) => !v)}
                    className="text-[var(--accent-mint)] hover:brightness-110 transition-colors"
                  >
                    {batchMode ? '切换单个添加' : '批量勾选导入'}
                  </button>
                )}
                {!batchMode && (
                  <button
                    type="button"
                    onClick={() => setManualModelInput((v) => !v)}
                    className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    {manualModelInput ? '从列表选择' : '手动输入'}
                  </button>
                )}
              </div>
            </div>

            {batchMode && !editing ? (
              <div className="rounded-xl bg-[#161618] border border-white/[0.09] overflow-hidden">
                <div className="px-3 py-2 border-b border-white/[0.06] flex items-center gap-2">
                  <input
                    value={batchFilter}
                    onChange={(e) => setBatchFilter(e.target.value)}
                    placeholder="过滤模型 ID，勾选需要批量导入的模型..."
                    className="flex-1 bg-transparent text-[12px] font-mono text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
                  />
                  {batchSelected.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setBatchSelected([])}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      清空勾选
                    </button>
                  )}
                </div>
                <div className="max-h-40 overflow-y-auto p-1.5 space-y-0.5">
                  {filteredBatchModels.map((m) => {
                    const checked = batchSelected.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleBatchModel(m)}
                        className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-left text-[12px] font-mono transition-colors ${
                          checked
                            ? 'bg-[var(--accent-mint-soft)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-white/[0.05]'
                        }`}
                      >
                        <span className="truncate">{m}</span>
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            checked
                              ? 'bg-[var(--accent-mint)] border-[var(--accent-mint)] text-[#111112]'
                              : 'border-white/25'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3 stroke-[2.8]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {manualModelInput || modelChoices.length === 0 ? (
                  <input
                    value={modelId}
                    onChange={(e) => applyModelIdChange(e.target.value)}
                    placeholder="输入准确模型 ID，例如 deepseek-reasoner / claude-sonnet-4-20250514"
                    className="w-full h-10 px-3.5 rounded-lg bg-[#232326] border border-white/[0.1] text-[13px] font-mono text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                  />
                ) : (
                  <DarkSelect
                    value={modelId}
                    onChange={(val) => applyModelIdChange(val)}
                    placeholder="请选择模型 ID"
                    searchPlaceholder="筛选模型 ID..."
                    headerHint={
                      remoteFetched && remoteModels.length > 0 ? (
                        <span className="flex items-center gap-1.5 text-[var(--accent-mint)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-mint)]" />
                          接口实测返回 {remoteModels.length} 个可用模型
                        </span>
                      ) : (
                        <span>常用预设 · 建议填写 Key 后点右上角「拉取远端列表」</span>
                      )
                    }
                    options={modelChoices.map((m) => ({
                      value: m,
                      label: m,
                      mono: true,
                    }))}
                    buttonClassName="!bg-[#232326] hover:!bg-[#27272b] !border-white/[0.1]"
                  />
                )}

                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="自定义显示别名（选填，留空则显示模型 ID）"
                  className="mt-2.5 w-full h-9 px-3.5 rounded-lg bg-[#18181a] border border-white/[0.07] text-[12.5px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                />
              </>
            )}

            {/* Explicit Model Capabilities (no forced blind regex) */}
            <div className="mt-3.5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSupportsThinking((v) => !v);
                  setCapabilitiesTouched(true);
                }}
                className={`px-3 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 ${
                  supportsThinking
                    ? 'border-[var(--accent-mint)]/50 bg-[var(--accent-mint-soft)]/50'
                    : 'border-white/[0.08] bg-[#18181a]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--accent-mint)]" />
                    <span>深度思考能力</span>
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                    支持思考链与思考强度参数
                  </div>
                </div>
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                    supportsThinking
                      ? 'bg-[var(--accent-mint)] border-[var(--accent-mint)] text-[#111112]'
                      : 'border-white/25'
                  }`}
                >
                  {supportsThinking && <Check className="w-3 h-3 stroke-[2.8]" />}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSupportsTools((v) => !v);
                  setCapabilitiesTouched(true);
                }}
                className={`px-3 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 ${
                  supportsTools
                    ? 'border-[var(--accent-mint)]/50 bg-[var(--accent-mint-soft)]/50'
                    : 'border-white/[0.08] bg-[#18181a]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5 text-[var(--accent-mint)]" />
                    <span>Agent 工具调用</span>
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                    支持 Function Calling / MCP
                  </div>
                </div>
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                    supportsTools
                      ? 'bg-[var(--accent-mint)] border-[var(--accent-mint)] text-[#111112]'
                      : 'border-white/25'
                  }`}
                >
                  {supportsTools && <Check className="w-3 h-3 stroke-[2.8]" />}
                </span>
              </button>
            </div>

            {/* Context Window & Max Output Tokens (Preset OR direct numeric override) */}
            <div className="mt-3.5 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] text-[var(--text-muted)] mb-1.5">
                  上下文窗口 (Tokens)
                </label>
                <div className="flex gap-1.5">
                  <DarkSelect
                    size="sm"
                    value={
                      CONTEXT_WINDOW_PRESETS.some((p) => p.value === contextWindow)
                        ? String(contextWindow)
                        : ''
                    }
                    placeholder={`${contextWindow.toLocaleString()}`}
                    onChange={(val) => {
                      setContextWindow(Number(val));
                      setLimitsTouched(true);
                    }}
                    className="flex-1"
                    options={CONTEXT_WINDOW_PRESETS.map((p) => ({
                      value: String(p.value),
                      label: p.label,
                      mono: true,
                    }))}
                    buttonClassName="!h-9 !bg-[#232326] hover:!bg-[#27272b] !border-white/[0.1]"
                  />
                  <input
                    type="number"
                    min={2048}
                    step={1024}
                    value={contextWindow}
                    onChange={(e) => {
                      setContextWindow(Number(e.target.value) || 0);
                      setLimitsTouched(true);
                    }}
                    title="自定义精确 Token 数"
                    className="w-[84px] h-9 px-2 rounded-lg bg-[#161618] border border-white/[0.1] text-[11.5px] font-mono text-[var(--text-primary)] tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[12px] text-[var(--text-muted)] mb-1.5">
                  单次最大输出 (0=跟随默认)
                </label>
                <div className="flex gap-1.5">
                  <DarkSelect
                    size="sm"
                    value={
                      MAX_OUTPUT_PRESETS.some((p) => p.value === maxOutputTokens)
                        ? String(maxOutputTokens)
                        : ''
                    }
                    placeholder={`${maxOutputTokens.toLocaleString()}`}
                    onChange={(val) => {
                      setMaxOutputTokens(Number(val));
                      setLimitsTouched(true);
                    }}
                    className="flex-1"
                    options={MAX_OUTPUT_PRESETS.map((p) => ({
                      value: String(p.value),
                      label: p.label,
                      mono: true,
                    }))}
                    buttonClassName="!h-9 !bg-[#232326] hover:!bg-[#27272b] !border-white/[0.1]"
                  />
                  <input
                    type="number"
                    min={0}
                    step={1024}
                    value={maxOutputTokens}
                    onChange={(e) => {
                      setMaxOutputTokens(Math.max(0, Number(e.target.value) || 0));
                      setLimitsTouched(true);
                    }}
                    title="自定义精确最大输出 Token（0 表示不传 max_tokens 由服务端默认决定）"
                    className="w-[76px] h-9 px-2 rounded-lg bg-[#161618] border border-white/[0.1] text-[11.5px] font-mono text-[var(--text-primary)] tabular-nums"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-white/[0.06] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-5 rounded-lg bg-[#26262a] hover:bg-[#303036] border border-white/[0.08] text-[13px] text-[var(--text-primary)] transition-colors active:scale-[0.97]"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving || (batchMode && !editing && batchSelected.length === 0)}
            className="h-9 px-5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[13px] font-semibold transition-colors active:scale-[0.97] disabled:opacity-50"
          >
            {saving
              ? '保存中...'
              : batchMode && !editing
              ? `批量导入 (${batchSelected.length})`
              : '保存模型'}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ModelSettingsPane: React.FC<ModelSettingsPaneProps> = ({
  models,
  settings,
  modelsJsonPath,
  onModelsChanged,
  onUpdateSettings,
  onDetectLocalModels,
  onShowToast,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<CustomModelEntry | null>(null);
  const [testingRowId, setTestingRowId] = useState<string | null>(null);
  const [reloadingFile, setReloadingFile] = useState(false);
  const [detecting, setDetecting] = useState(false);

  const handleSaveEntry = async (entry: CustomModelEntry) => {
    const exists = models.some((m) => m.id === entry.id);
    const res = await bridge.saveModel(entry);
    onModelsChanged(res.models, exists ? undefined : `custom:${entry.id}`);
    setModalOpen(false);
    setEditingEntry(null);
    onShowToast(
      exists
        ? `已更新「${entry.displayName}」并同步至 SQLite 与 models.json`
        : `已接入「${entry.displayName}」并同步落盘`
    );
  };

  const handleSaveBatch = async (entries: CustomModelEntry[]) => {
    const res = await bridge.saveModelsBatch(entries);
    const firstId = res.savedModels[0]?.id;
    onModelsChanged(
      res.models,
      !settings.selectedModel && firstId ? `custom:${firstId}` : undefined
    );
    setModalOpen(false);
    setEditingEntry(null);
    onShowToast(`已批量导入 ${res.addedCount} 个模型并写入 models.json`);
  };

  const handleDeleteEntry = async (entry: CustomModelEntry) => {
    const res = await bridge.deleteModel(entry.id);
    const deletedKey = `custom:${entry.id}`;
    const nextSelected =
      settings.selectedModel === deletedKey
        ? res.models[0]
          ? `custom:${res.models[0].id}`
          : ''
        : settings.selectedModel;
    if (settings.auxiliaryModelId === deletedKey || settings.auxiliaryModelId === entry.id) {
      onUpdateSettings({ ...settings, selectedModel: nextSelected, auxiliaryModelId: 'auto' });
    }
    onModelsChanged(res.models, nextSelected);
    onShowToast(`已移除模型「${entry.displayName}」`);
  };

  const handleQuickTestRow = async (entry: CustomModelEntry) => {
    setTestingRowId(entry.id);
    try {
      const res = await bridge.testConnection({
        baseUrl: entry.baseUrl,
        apiKey: entry.apiKey,
        model: entry.modelId,
        apiFormat: entry.apiFormat,
        modelConfigId: entry.id,
      });
      if (res.models) {
        onModelsChanged(res.models);
      }
      onShowToast(`${entry.displayName}：${res.message}`);
    } catch (e: unknown) {
      onShowToast(`${entry.displayName}：${e instanceof Error ? e.message : '连接失败'}`);
    } finally {
      setTestingRowId(null);
    }
  };

  const handleReloadModelsFile = async () => {
    setReloadingFile(true);
    try {
      const res = await bridge.reloadModelsFile();
      onModelsChanged(res.models);
      onShowToast(`已从 models.json 重新加载 ${res.models.length} 个模型`);
    } finally {
      setReloadingFile(false);
    }
  };

  const handleDetectLocal = async () => {
    setDetecting(true);
    try {
      await onDetectLocalModels();
    } finally {
      setDetecting(false);
    }
  };

  const displayPath = modelsJsonPath
    ? modelsJsonPath.replace(/^C:\\Users\\[^\\]+/i, '%USERPROFILE%')
    : '%USERPROFILE%\\.workbuddy-studio\\models.json';

  const validAuxValue =
    settings.auxiliaryModelId === 'auto' ||
    models.some(
      (m) => `custom:${m.id}` === settings.auxiliaryModelId || m.id === settings.auxiliaryModelId
    )
      ? settings.auxiliaryModelId
      : 'auto';

  return (
    <div className="space-y-5">
      {/* Card 1: Real Configured Models (SQLite + models.json) */}
      <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
        <div className="px-5 py-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[14px] font-medium text-[var(--text-primary)]">
              已接入模型 ({models.length})
            </div>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-1.5 leading-relaxed">
              支持 OpenAI 兼容与 Anthropic 原生协议，同步保存至{' '}
              <button
                type="button"
                onClick={async () => {
                  const p = await bridge.revealModelsFile();
                  if (p) onShowToast(`已定位：${p}`);
                }}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4 decoration-white/30 hover:decoration-white/70 transition-colors cursor-pointer"
              >
                {displayPath}
              </button>
              。
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDetectLocal}
              disabled={detecting}
              title="自动探测本机 Ollama / LM Studio 与系统环境变量 API Key"
              className="h-8 px-3 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors active:scale-[0.96]"
            >
              <Radar className={`w-3.5 h-3.5 ${detecting ? 'animate-spin' : ''}`} />
              <span>探测本地</span>
            </button>

            <button
              type="button"
              onClick={handleReloadModelsFile}
              disabled={reloadingFile}
              title="从本地 models.json 热重载"
              className="w-8 h-8 rounded-lg bg-[var(--surface-input)] hover:bg-[var(--surface-card-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors active:scale-[0.95]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reloadingFile ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingEntry(null);
                setModalOpen(true);
              }}
              className="h-8 px-3.5 rounded-lg bg-[#f4f4f5] hover:bg-white text-[#141416] text-[12.5px] font-semibold transition-colors active:scale-[0.96]"
            >
              添加模型
            </button>
          </div>
        </div>

        <div className="border-t border-[var(--border-hairline)]">
          {models.length === 0 ? (
            <div className="px-5 py-7 text-center space-y-2">
              <div className="text-[13px] text-[var(--text-secondary)]">
                尚未配置任何大模型
              </div>
              <p className="text-[12px] text-[var(--text-muted)]">
                点击右上角「添加模型」接入 DeepSeek / OpenAI / Anthropic / 通义千问 / 混元 / 火山方舟 / 智谱 / Kimi，或运行 Ollama 后点「探测本地」。
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {models.map((entry) => {
                const isTesting = testingRowId === entry.id;
                const isSelected = settings.selectedModel === `custom:${entry.id}`;
                const family = inferModelFamily(entry.vendorId, entry.modelId);
                return (
                  <div
                    key={entry.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.025] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSettings({ ...settings, selectedModel: `custom:${entry.id}` });
                        onShowToast(`已切换主模型：${entry.displayName} · ${entry.vendorName}`);
                      }}
                      className="flex items-start gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <ModelFamilyIcon
                        family={family}
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          isSelected ? 'text-[var(--accent-mint)]' : 'text-[var(--text-primary)]'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                            {entry.displayName}
                          </span>
                          <span className="text-[11.5px] text-[var(--text-muted)]">
                            · {entry.vendorName}
                          </span>
                          <span className="text-[10.5px] font-mono text-[var(--text-muted)] px-1.5 py-[1px] rounded bg-white/[0.04] tabular-nums">
                            {formatWindowLabel(
                              entry.contextWindow ||
                                inferModelContextLimits(entry.modelId, entry.vendorId).contextWindow
                            )}
                          </span>
                          {entry.apiFormat === 'anthropic' && (
                            <span className="text-[10px] px-1.5 py-[1px] rounded bg-amber-500/15 text-amber-300">
                              Anthropic
                            </span>
                          )}
                          {entry.supportsThinking && (
                            <span className="text-[10px] px-1.5 py-[1px] rounded bg-white/[0.06] text-[var(--text-secondary)]">
                              思考
                            </span>
                          )}
                          {entry.supportsTools !== false && (
                            <span className="text-[10px] px-1.5 py-[1px] rounded bg-white/[0.06] text-[var(--text-secondary)]">
                              工具
                            </span>
                          )}
                          {isSelected && (
                            <span className="px-1.5 py-[1px] rounded bg-[var(--accent-mint-soft)] text-[10.5px] text-[var(--accent-mint)]">
                              使用中
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                          <span className="font-mono truncate max-w-[220px]">{entry.modelId}</span>
                          <span>·</span>
                          {entry.lastTestOk === true ? (
                            <span className="text-[var(--accent-mint)] inline-flex items-center gap-1 tabular-nums">
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-mint)]" />
                              已验证连通
                              {entry.lastTestLatencyMs ? ` (${entry.lastTestLatencyMs} ms)` : ''}
                            </span>
                          ) : entry.lastTestOk === false ? (
                            <span
                              title={entry.lastTestMessage || '上次连通测试失败'}
                              className="text-[var(--accent-danger)] inline-flex items-center gap-1 truncate max-w-[210px]"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-danger)] shrink-0" />
                              {entry.lastTestMessage || '连通失败'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-white/25" />
                              未测试连通性
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 text-[var(--text-secondary)] shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEntry(entry);
                          setModalOpen(true);
                        }}
                        title="编辑模型配置"
                        className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors active:scale-[0.95]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleQuickTestRow(entry)}
                        disabled={isTesting}
                        title="实测接口连通性并记录延迟"
                        className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--text-primary)] transition-colors active:scale-[0.95]"
                      >
                        {isTesting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-mint)]" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(entry)}
                        title="移除此模型"
                        className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/[0.06] hover:text-[var(--accent-danger)] transition-colors active:scale-[0.95]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Card 2: Auxiliary Task Model */}
      <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
        <div className="px-5 py-4">
          <div className="text-[14px] font-medium text-[var(--text-primary)]">辅助任务模型</div>
          <p className="text-[12.5px] text-[var(--text-muted)] mt-1.5 leading-relaxed">
            用于提示词润色、自动标题、上下文压缩摘要与记忆提炼，建议选用响应快、非长思考模型。
          </p>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 text-[13px] text-[var(--text-primary)]">
            <span>选择模型</span>
            <span
              title="若选「跟随当前主模型」，将直接使用当前正在聊天的模型执行润色与摘要"
              className="text-[var(--text-muted)] hover:text-[var(--text-secondary)] cursor-help"
            >
              <Info className="w-3.5 h-3.5" />
            </span>
          </div>

          <DarkSelect
            size="sm"
            value={validAuxValue}
            onChange={(val) => {
              onUpdateSettings({ ...settings, auxiliaryModelId: val });
              onShowToast('辅助任务模型已更新');
            }}
            className="w-[240px] shrink-0"
            options={[
              { value: 'auto', label: '跟随当前主模型（推荐）' },
              ...models.map((cm) => ({
                value: `custom:${cm.id}`,
                label: `${cm.displayName} · ${cm.vendorName}`,
              })),
            ]}
          />
        </div>
      </div>

      {modalOpen && (
        <AddEditModelModal
          editing={editingEntry}
          onSaveSingle={handleSaveEntry}
          onSaveBatch={handleSaveBatch}
          onClose={() => {
            setModalOpen(false);
            setEditingEntry(null);
          }}
          onShowToast={onShowToast}
        />
      )}
    </div>
  );
};
