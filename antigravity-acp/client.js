window.__ModuleLoader__.load({
  id: '@local/dsh-antigravity-acp',
  factory(require) {
    const React = require('react')
    const { createElement: h, useCallback, useEffect, useMemo, useRef, useState } = React

    const PLUGIN_ID = '@local/dsh-antigravity-acp'
    const NS = 'antigravity-acp'
    const TRACE_ROUTE = 'api/antigravity-acp/trace'
    const SETTINGS_ROUTE = 'api/antigravity-acp/settings'
    const ACTIVITY_ROUTE = 'api/antigravity-acp/activity'
    const DIRECT_PROVIDER_ID = 'antigravity'
    const DIRECT_ACTIVITY_NODE_KIND = 'antigravity-activity'
    const ROUTE_HINT_KIND = 'antigravity-route-hint'
    const JOB_ID_RE = /antigravity-[0-9a-f]{16}/
    const POLL_INTERVAL_MS = 1000
    const QUIET_WAIT_MS = 10000

    const copy = {
      zh: {
        'brand': 'Antigravity',
        'card.preparing': '准备派工…',
        'card.dispatching': '正在启动后台任务…',
        'card.startFailed': '派工失败',
        'card.loading': '正在读取运行状态…',
        'card.noTrace': '无过程记录',
        'card.noTraceSummary': '该任务没有可回看的过程记录（可能是旧版任务或记录已释放）。',
        'card.noJobId': '未从返回结果中识别到任务 ID。',
        'card.waitingFirst': '已派工，等待 Antigravity 上报首个动作…',
        'card.waitingLong': '已等待 {duration}，正在等待 Antigravity 新上报…',
        'card.waitingNote': '仅显示已上报动作，不会推测未上报进度。',
        'card.status.running': '运行中',
        'card.status.completed': '已完成',
        'card.status.killed': '已停止',
        'card.status.failed': '已失败',
        'card.status.interrupted': '已中断',
        'card.stop': '停止',
        'card.stopping': '停止中…',
        'card.stopAria': '停止 Antigravity 任务',
        'card.stopFailed': '停止失败：{message}',
        'card.stopFailedGeneric': '停止任务失败，请重试。',
        'card.stopUnavailable': '当前环境不支持停止后台任务。',
        'card.fetchFailed': '读取过程失败：{message}',
        'card.retry': '重试',
        'card.refresh': '重新检查',
        'card.expandAria': '展开 Antigravity 过程详情',
        'card.collapseAria': '收起 Antigravity 过程详情',
        'card.dropped': '已省略最早的 {count} 条上报步骤',
        'card.noStepsRunning': '尚未收到 Antigravity 上报步骤。',
        'card.noStepsSettled': '本次任务未记录到过程步骤。',
        'card.jobIdLabel': '任务 ID',
        'card.modelLabel': '模型',
        'card.levelLabel': '强度',
        'card.rawOutput': '返回文本',
        'card.inspect': '查看轨迹',
        'card.settingsHint': '默认模型与推理强度可在「设置 → 通用 → Antigravity」调整（仅影响后续派工，不改 DSH 主模型）。',
        'step.kind.phase': '阶段',
        'step.kind.tool': '工具',
        'step.kind.tool_call': '工具',
        'step.kind.tool_call_update': '工具',
        'step.kind.permission': '授权',
        'step.kind.plan': '计划',
        'step.kind.thought': '思考',
        'step.kind.message': '回复',
        'step.kind.status': '状态',
        'step.kind.error': '错误',
        'step.kind.info': '信息',
        'duration.seconds': '{seconds}秒',
        'duration.minutes': '{minutes}分{seconds}秒',
        'duration.hours': '{hours}小时{minutes}分',
        'settings.title': 'Antigravity',
        'settings.subtitle': '直接续聊请在输入框的模型菜单选择 Antigravity。这里仅设置后台派工的默认模型与强度；两种方式都需要完全权限。',
        'settings.open': '配置',
        'settings.close': '收起',
        'settings.inspecting': '正在探测本机 Antigravity CLI 可选项…',
        'settings.previewing': '正在获取该模型的推理强度选项…',
        'settings.inspectFailed': '探测 Antigravity 配置失败：{message}',
        'settings.previewFailed': '获取该模型的强度选项失败：{message}',
        'settings.saveFailed': '保存配置失败：{message}',
        'settings.retry': '重试',
        'settings.refresh': '重新探测',
        'settings.reset': '取消修改',
        'settings.save': '保存',
        'settings.saving': '保存中…',
        'settings.saved': '已保存，将应用于后续 Antigravity 派工。',
        'settings.modelLabel': '默认模型',
        'settings.levelLabel': '默认推理强度',
        'settings.cliDefault': '沿用 CLI 默认',
        'settings.currentCli': '当前 CLI 默认：{value}',
        'settings.noModelOptions': '当前 CLI 未返回可选模型列表，将沿用 CLI 默认。',
        'settings.noLevelOptions': '所选模型未提供可调推理强度，将沿用 CLI 默认。',
        'settings.unsupportedOption': '{value}（当前 CLI 未列出）',
        'settings.unsupportedModelHint': '当前值「{value}」不在本机 CLI 返回的模型列表中，建议切换或改为「沿用 CLI 默认」。',
        'settings.unsupportedLevelHint': '当前值「{value}」不在该模型支持的强度列表中，建议切换或改为「沿用 CLI 默认」。',
        'settings.scopeNote': '留空（沿用 CLI 默认）表示使用本机 agy 当前配置；点击保存后仅对后续新派工生效，不会改动 DSH 主模型。',
        'direct.thought': 'Antigravity 思考',
        'direct.tools': 'Antigravity 工具调用',
        'direct.both': 'Antigravity 思考与工具',
        'direct.count': '{count} 次调用',
        'direct.read': '读取', 'direct.edit': '写入', 'direct.delete': '删除', 'direct.move': '移动',
        'direct.search': '搜索', 'direct.execute': '执行', 'direct.fetch': '获取',
        'direct.pending': '准备执行', 'direct.unconfirmed': '未报告结果',
        'direct.dropped': '已省略最早的 {count} 次调用',
        'direct.expandAria': '展开{title}', 'direct.collapseAria': '收起{title}',
      },
      en: {
        'brand': 'Antigravity',
        'card.preparing': 'Preparing delegation…',
        'card.dispatching': 'Starting background task…',
        'card.startFailed': 'Failed to start',
        'card.loading': 'Checking live status…',
        'card.noTrace': 'No trace',
        'card.noTraceSummary': 'No trace record is available for this job (it may be from an older version or no longer retained).',
        'card.noJobId': 'Could not find a job ID in the tool result.',
        'card.waitingFirst': 'Task started. Waiting for Antigravity to report its first action…',
        'card.waitingLong': 'Waiting {duration} for next report from Antigravity…',
        'card.waitingNote': 'Only reported actions are shown; unreported progress is never assumed.',
        'card.status.running': 'Running',
        'card.status.completed': 'Completed',
        'card.status.killed': 'Stopped',
        'card.status.failed': 'Failed',
        'card.status.interrupted': 'Interrupted',
        'card.stop': 'Stop',
        'card.stopping': 'Stopping…',
        'card.stopAria': 'Stop Antigravity task',
        'card.stopFailed': 'Stop failed: {message}',
        'card.stopFailedGeneric': 'Could not stop the task. Try again.',
        'card.stopUnavailable': 'Stopping background jobs is unavailable here.',
        'card.fetchFailed': 'Failed to load trace: {message}',
        'card.retry': 'Retry',
        'card.refresh': 'Check again',
        'card.expandAria': 'Expand Antigravity trace details',
        'card.collapseAria': 'Collapse Antigravity trace details',
        'card.dropped': '{count} earlier reported steps were truncated',
        'card.noStepsRunning': 'No steps reported by Antigravity yet.',
        'card.noStepsSettled': 'No steps were recorded for this run.',
        'card.jobIdLabel': 'Job ID',
        'card.modelLabel': 'Model',
        'card.levelLabel': 'Effort',
        'card.rawOutput': 'Tool output',
        'card.inspect': 'Inspect',
        'card.settingsHint': 'Adjust default model and effort in Settings → General → Antigravity (applies to future tasks only; does not change DSH’s main model).',
        'step.kind.phase': 'Phase',
        'step.kind.tool': 'Tool',
        'step.kind.tool_call': 'Tool',
        'step.kind.tool_call_update': 'Tool',
        'step.kind.permission': 'Approval',
        'step.kind.plan': 'Plan',
        'step.kind.thought': 'Thinking',
        'step.kind.message': 'Reply',
        'step.kind.status': 'Status',
        'step.kind.error': 'Error',
        'step.kind.info': 'Info',
        'duration.seconds': '{seconds}s',
        'duration.minutes': '{minutes}m {seconds}s',
        'duration.hours': '{hours}h {minutes}m',
        'settings.title': 'Antigravity',
        'settings.subtitle': 'For direct chat, choose Antigravity in the composer model menu. These defaults apply only to delegated tasks. Both modes require Full access.',
        'settings.open': 'Configure',
        'settings.close': 'Hide',
        'settings.inspecting': 'Inspecting local Antigravity CLI options…',
        'settings.previewing': 'Loading reasoning effort options for this model…',
        'settings.inspectFailed': 'Could not inspect Antigravity settings: {message}',
        'settings.previewFailed': 'Could not load options for this model: {message}',
        'settings.saveFailed': 'Could not save settings: {message}',
        'settings.retry': 'Retry',
        'settings.refresh': 'Re-detect',
        'settings.reset': 'Reset',
        'settings.save': 'Save',
        'settings.saving': 'Saving…',
        'settings.saved': 'Saved. Will apply to future Antigravity tasks.',
        'settings.modelLabel': 'Default model',
        'settings.levelLabel': 'Default reasoning effort',
        'settings.cliDefault': 'Use CLI default',
        'settings.currentCli': 'Current CLI default: {value}',
        'settings.noModelOptions': 'The local CLI returned no selectable models; CLI default will be used.',
        'settings.noLevelOptions': 'This model has no configurable effort options; CLI default will be used.',
        'settings.unsupportedOption': '{value} (not listed by CLI)',
        'settings.unsupportedModelHint': 'Saved value "{value}" is not listed by the local CLI. Choose another model or "Use CLI default".',
        'settings.unsupportedLevelHint': 'Saved value "{value}" is not supported for this model. Choose another level or "Use CLI default".',
        'settings.scopeNote': '"Use CLI default" follows your local agy configuration. Saving affects future tasks only and never changes DSH’s main model.',
        'direct.thought': 'Antigravity thinking',
        'direct.tools': 'Antigravity tool calls',
        'direct.both': 'Antigravity thinking and tools',
        'direct.count': '{count} calls',
        'direct.read': 'Read', 'direct.edit': 'Write', 'direct.delete': 'Delete', 'direct.move': 'Move',
        'direct.search': 'Search', 'direct.execute': 'Run', 'direct.fetch': 'Fetch',
        'direct.pending': 'Pending', 'direct.unconfirmed': 'No result reported',
        'direct.dropped': '{count} earlier calls omitted',
        'direct.expandAria': 'Expand {title}', 'direct.collapseAria': 'Collapse {title}',
      },
    }

    const KNOWN_STEP_KINDS = new Set([
      'phase', 'tool', 'tool_call', 'tool_call_update', 'permission', 'plan', 'thought', 'message', 'status', 'error', 'info',
    ])

    const CSS = `
.ag-card {
  margin: 4px 0;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-card-fill, rgba(0, 0, 0, 0.02));
  color: var(--dsw-alias-label-primary, #1b1b1b);
  overflow: hidden;
}
.ag-card-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
}
.ag-card-toggle {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.ag-card-toggle:disabled {
  cursor: default;
}
.ag-card-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 20px;
}
.ag-card-lead {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 16px;
  height: 16px;
}
.ag-dot {
  display: block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--dsw-alias-state-idle-primary, #9aa0a6);
}
.ag-dot[data-tone="completed"] { background: var(--dsw-alias-state-success-primary, #22c55e); }
.ag-dot[data-tone="killed"],
.ag-dot[data-tone="interrupted"] { background: var(--dsw-alias-state-warn-primary, #f59e0b); }
.ag-dot[data-tone="failed"] { background: var(--dsw-alias-state-error-primary, #dc2626); }
.ag-brand {
  flex: none;
  font-weight: 500;
  color: var(--dsw-alias-label-primary, #1b1b1b);
}
.ag-title {
  flex: 1 1 120px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-secondary, #5c5c5c);
}
.ag-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  height: 18px;
  border-radius: var(--dsw-radius-xs, 4px);
  background: var(--dsw-alias-bg-module-platform, rgba(0, 0, 0, 0.05));
  color: var(--dsw-alias-label-secondary, #5c5c5c);
  font-size: 11px;
  line-height: 18px;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ag-pill[data-tone="running"] {
  background: var(--dsw-alias-state-business-tertiary, rgba(65, 118, 230, 0.12));
  color: var(--dsw-alias-state-business-primary, #4176e6);
}
.ag-pill[data-tone="completed"] {
  background: var(--dsw-alias-state-success-tertiary, rgba(34, 197, 94, 0.12));
  color: var(--dsw-alias-state-success-primary, #16a34a);
}
.ag-pill[data-tone="killed"],
.ag-pill[data-tone="interrupted"] {
  background: var(--dsw-alias-state-warn-tertiary, rgba(245, 158, 11, 0.14));
  color: var(--dsw-alias-state-warn-label, #c27803);
}
.ag-pill[data-tone="failed"] {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 12%, transparent);
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.ag-card-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-left: 22px;
  min-width: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #666);
}
.ag-card-sub[data-tone="error"] {
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.ag-card-sub[data-tone="warn"] {
  color: var(--dsw-alias-state-warn-label, #c27803);
}
.ag-sub-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ag-card-actions {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding-top: 1px;
}
.ag-duration {
  font-size: 11px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-caption, #8a8f98);
  white-space: nowrap;
}
.ag-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-xs, 4px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #666);
  cursor: pointer;
}
.ag-chevron:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06));
  color: var(--dsw-alias-label-primary, #1b1b1b);
}
.ag-chevron svg {
  transition: transform var(--ds-transition-duration-fast, 0.1s) var(--ds-ease-in-out, ease);
}
.ag-chevron[aria-expanded="true"] svg {
  transform: rotate(180deg);
}
.ag-card-inline-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px 6px 32px;
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.05));
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.ag-card-body {
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-markdown-code-block, transparent);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ag-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, #666);
}
.ag-mono {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Consolas, monospace);
}
.ag-detail-box {
  padding: 6px 8px;
  border-radius: var(--dsw-radius-xs, 4px);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-bg-base, transparent);
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, #5c5c5c);
  white-space: pre-wrap;
  word-break: break-word;
}
.ag-detail-box[data-tone="error"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 35%, transparent);
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.ag-dropped {
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-caption, #8a8f98);
  padding: 2px 0;
}
.ag-steps {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 240px;
  overflow-y: auto;
  padding-right: 4px;
}
.ag-step {
  display: grid;
  grid-template-columns: max-content max-content minmax(0, 1fr);
  column-gap: 8px;
  align-items: baseline;
  font-size: 12px;
  line-height: 18px;
}
.ag-step-time {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-caption, #8a8f98);
  white-space: nowrap;
}
.ag-step-kind {
  font-size: 11px;
  line-height: 16px;
  padding: 0 5px;
  border-radius: var(--dsw-radius-xs, 4px);
  background: var(--dsw-alias-bg-module-platform, rgba(0, 0, 0, 0.05));
  color: var(--dsw-alias-label-secondary, #5c5c5c);
  white-space: nowrap;
}
.ag-step-kind[data-kind="error"] {
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.ag-step-text {
  min-width: 0;
  color: var(--dsw-alias-label-primary, #1b1b1b);
  white-space: pre-wrap;
  word-break: break-word;
}
.ag-empty {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #666);
}
.ag-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 6px;
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-caption, #8a8f98);
}
.ag-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.14));
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-base, transparent);
  color: var(--dsw-alias-label-primary, #1b1b1b);
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  cursor: pointer;
}
.ag-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06));
}
.ag-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.ag-btn.sm {
  height: 22px;
  padding: 0 8px;
  font-size: 11px;
}
.ag-btn.danger {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 40%, transparent);
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.ag-btn.danger:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover-danger, rgba(236, 19, 19, 0.08));
}
.ag-btn.primary {
  border-color: transparent;
  background: var(--dsw-alias-button-primary-fill, #111);
  color: var(--dsw-alias-label-primary-foreground, #fff);
}
.ag-btn.primary:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover, #333);
}
.ag-btn.selector {
  height: 32px;
  padding: 0 12px;
  border: none;
  background: var(--dsw-alias-bg-module-platform, rgba(0, 0, 0, 0.05));
  font-size: 13px;
}
.ag-btn.selector:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.08));
}
.ag-btn.selector svg {
  transition: transform var(--ds-transition-duration-fast, 0.1s) var(--ds-ease-in-out, ease);
}
.ag-btn.selector[aria-expanded="true"] svg {
  transform: rotate(180deg);
}
.ag-spinner {
  flex: none;
  color: var(--dsw-alias-state-business-primary, #4176e6);
  animation: ag-spin 1s linear infinite;
}
@keyframes ag-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ag-spinner { animation: none; } }

.ag-settings {
  padding: 16px 0;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
}
.ag-settings-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.ag-settings-text {
  flex: 1 1 auto;
  min-width: 0;
}
.ag-settings-title {
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-primary, #1b1b1b);
}
.ag-settings-desc {
  margin-top: 4px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, #5c5c5c);
}
.ag-settings-panel {
  margin-top: 12px;
  padding: 14px 16px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-card-fill, rgba(0, 0, 0, 0.02));
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ag-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ag-field-label {
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-primary, #1b1b1b);
}
.ag-select {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.16));
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1b1b1b);
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
}
.ag-select option {
  background: var(--dsw-alias-bg-layer-2, #fff);
  color: var(--dsw-alias-label-primary, #1b1b1b);
}
.ag-select:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.ag-field-hint {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #666);
}
.ag-field-warn {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-warn-label, #c27803);
}
.ag-status-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary, #5c5c5c);
}
.ag-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 35%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 6%, transparent);
  color: var(--dsw-alias-state-error-primary, #dc2626);
  font-size: 12px;
  line-height: 18px;
}
.ag-settings-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding-top: 8px;
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
}
.ag-settings-note {
  flex: 1 1 220px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #666);
}
.ag-settings-note[data-tone="success"] {
  color: var(--dsw-alias-state-success-primary, #16a34a);
}
.ag-settings-buttons {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.ag-da {
  min-width: 0;
}
.ag-da-head {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--dsw-alias-label-tertiary, #666);
  font: inherit;
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
  text-align: left;
  cursor: pointer;
  transition: color 100ms ease;
}
@media (hover: hover) {
  .ag-da-head:hover {
    color: var(--dsw-alias-label-secondary, #444);
  }
}
.ag-da-head[data-tone="failed"] {
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.ag-da-head[data-tone="killed"],
.ag-da-head[data-tone="interrupted"] {
  color: var(--dsw-alias-state-warn-label, #c27803);
}
.ag-da-lead {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: calc(16px + var(--dsh-content-font-delta, 0px));
  height: calc(16px + var(--dsh-content-font-delta, 0px));
  color: inherit;
}
.ag-da-chev { display: inline-flex; }
.ag-da-chev svg { transform: rotate(-90deg); transition: transform 100ms ease; }
.ag-da-head[aria-expanded="true"] .ag-da-chev svg { transform: none; }
.ag-da-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ag-da-label[data-running="true"] {
  color: var(--dsw-alias-label-secondary, #444);
}
.ag-da-count {
  flex: none;
  font-size: var(--dsh-content-font-size-secondary, 12px);
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-caption, #8a8f98);
}
.ag-da-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px 0 4px calc(22px + var(--dsh-content-font-delta, 0px));
  min-width: 0;
}
.ag-da-thought, .ag-da-tools { overflow-y: auto; overflow-wrap: anywhere; }
.ag-da-thought {
  max-height: min(10em, 24vh);
  padding-inline-start: 8px;
  border-inline-start: 2px solid var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-secondary);
}
.ag-da-tools { max-height: min(9em, 22vh); }
.ag-da-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
  color: var(--dsw-alias-label-tertiary, #666);
}
.ag-da-row-state {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
}
.ag-da-dot {
  display: block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-state-idle-primary, #9aa0a6);
}
.ag-da-dot[data-status="completed"] { background: var(--dsw-alias-state-success-primary, #22c55e); }
.ag-da-dot[data-status="failed"] { background: var(--dsw-alias-state-error-primary, #dc2626); }
.ag-da-row-title {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-secondary, #444);
}
.ag-da-row[data-status="failed"] .ag-da-row-title {
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.ag-da-row-target {
  flex: 1 1 80px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
  color: var(--dsw-alias-label-caption, #8a8f98);
}
@media (prefers-reduced-motion: reduce) {
  .ag-da-head, .ag-da-chev svg { transition: none; }
}
`

    function installStyles() {
      if (typeof document === 'undefined') return () => {}
      if (document.querySelector(`style[data-plugin-css="${NS}"]`) !== null) return () => {}
      const tag = document.createElement('style')
      tag.dataset.plugin = PLUGIN_ID
      tag.dataset.pluginCss = NS
      tag.textContent = CSS
      document.head.appendChild(tag)
      return () => tag.remove()
    }

    async function requestJson(url, init) {
      let response
      try {
        response = await fetch(url, { cache: 'no-store', ...init })
      } catch (err) {
        if (err && err.name === 'AbortError') throw err
        throw new Error(err && err.message ? err.message : 'Network error')
      }
      const raw = await response.text()
      let body = null
      if (raw !== '') {
        try { body = JSON.parse(raw) } catch { body = null }
      }
      if (!response.ok) {
        const message = typeof body?.error === 'string' && body.error.trim() !== ''
          ? body.error.trim()
          : typeof body?.error?.message === 'string' && body.error.message.trim() !== ''
            ? body.error.message.trim()
            : `HTTP ${response.status}`
        throw new Error(message)
      }
      return body
    }

    function firstLine(text) {
      if (typeof text !== 'string') return ''
      const trimmed = text.trim()
      const idx = trimmed.indexOf('\n')
      return idx === -1 ? trimmed : trimmed.slice(0, idx).trim()
    }

    function flattenContentBlocks(blocks) {
      if (!Array.isArray(blocks)) return ''
      const parts = []
      for (const item of blocks) {
        if (typeof item === 'string') parts.push(item)
        else if (item && item.type === 'text' && typeof item.text === 'string') parts.push(item.text)
        else if (item != null) {
          try { parts.push(JSON.stringify(item)) } catch {}
        }
      }
      return parts.join('\n')
    }

    function extractResultText(block) {
      if (!block || typeof block !== 'object') return ''
      if (Array.isArray(block.content)) {
        const text = flattenContentBlocks(block.content)
        if (text !== '') return text
      } else if (typeof block.content === 'string' && block.content !== '') {
        return block.content
      }
      if (typeof block.result === 'string' && block.result !== '') return block.result
      if (Array.isArray(block.result)) {
        const text = flattenContentBlocks(block.result)
        if (text !== '') return text
      } else if (block.result && typeof block.result === 'object') {
        if (typeof block.result.text === 'string' && block.result.text !== '') return block.result.text
        if (Array.isArray(block.result.content)) {
          const text = flattenContentBlocks(block.result.content)
          if (text !== '') return text
        }
      }
      if (block.error && typeof block.error === 'object') {
        const msg = [block.error.name, block.error.code, block.error.reason].filter(v => typeof v === 'string' && v).join(': ')
        if (msg) return msg
      }
      return ''
    }

    function extractJobId(resultText) {
      if (typeof resultText !== 'string' || resultText === '') return null
      const match = resultText.match(JOB_ID_RE)
      return match ? match[0] : null
    }

    function extractDescription(block) {
      if (!block || typeof block !== 'object') return ''
      if (block.args && typeof block.args.text === 'function') {
        try {
          const desc = block.args.text('description')
          if (typeof desc === 'string' && desc.trim() !== '') return firstLine(desc)
        } catch {}
      }
      if (block.args && typeof block.args === 'object' && typeof block.args.description === 'string' && block.args.description.trim() !== '') {
        return firstLine(block.args.description)
      }
      const raw = typeof block.argsRaw === 'string' ? block.argsRaw : typeof block.call?.argsRaw === 'string' ? block.call.argsRaw : ''
      if (raw !== '') {
        try {
          const parsed = JSON.parse(raw)
          if (parsed && typeof parsed.description === 'string' && parsed.description.trim() !== '') {
            return firstLine(parsed.description)
          }
        } catch {}
      }
      return ''
    }

    function normalizeTrace(raw) {
      if (raw === null || raw === undefined) return null
      if (typeof raw !== 'object') return null
      const status = ['running', 'completed', 'killed', 'failed', 'interrupted'].includes(raw.status)
        ? raw.status
        : 'running'
      const steps = Array.isArray(raw.steps)
        ? raw.steps
          .filter(step => step && typeof step === 'object')
          .map(step => ({
            at: typeof step.at === 'number' && Number.isFinite(step.at) ? step.at : 0,
            kind: typeof step.kind === 'string' ? step.kind : '',
            text: typeof step.text === 'string' ? step.text : '',
          }))
        : []
      return {
        id: typeof raw.id === 'string' ? raw.id : '',
        owner: typeof raw.owner === 'string' ? raw.owner : '',
        title: typeof raw.title === 'string' ? raw.title : '',
        status,
        model: typeof raw.model === 'string' ? raw.model.trim() : '',
        level: typeof raw.level === 'string' ? raw.level.trim() : '',
        startedAt: typeof raw.startedAt === 'number' && Number.isFinite(raw.startedAt) ? raw.startedAt : 0,
        steps,
        dropped: typeof raw.dropped === 'number' && Number.isFinite(raw.dropped) && raw.dropped > 0 ? Math.floor(raw.dropped) : 0,
        detail: typeof raw.detail === 'string' && raw.detail.trim() !== '' ? raw.detail.trim() : '',
      }
    }

    function normalizeAxis(axis) {
      if (!axis || typeof axis !== 'object') return { currentValue: '', options: [] }
      const seen = new Set()
      const options = []
      if (Array.isArray(axis.options)) {
        for (const item of axis.options) {
          if (!item || typeof item.value !== 'string' || item.value === '' || seen.has(item.value)) continue
          seen.add(item.value)
          const name = typeof item.name === 'string' && item.name.trim() !== '' ? item.name.trim() : item.value
          options.push({ value: item.value, name })
        }
      }
      const currentValue = typeof axis.currentValue === 'string' ? axis.currentValue : ''
      return { currentValue, options }
    }

    function normalizeSettings(raw) {
      const saved = {
        model: typeof raw?.saved?.model === 'string' ? raw.saved.model : '',
        level: typeof raw?.saved?.level === 'string' ? raw.saved.level : '',
      }
      const catalog = {
        model: normalizeAxis(raw?.catalog?.model),
        level: normalizeAxis(raw?.catalog?.level),
      }
      return { saved, catalog }
    }

    function resolveAxisName(axis, value) {
      if (!value) return ''
      const found = axis?.options?.find(o => o.value === value)
      return found ? found.name : value
    }

    function formatDuration(ms, t) {
      const total = Math.max(0, Math.floor(ms / 1000))
      const seconds = total % 60
      const minutes = Math.floor(total / 60) % 60
      const hours = Math.floor(total / 3600)
      if (hours > 0) return t('duration.hours', { hours, minutes })
      if (minutes > 0) return t('duration.minutes', { minutes, seconds })
      return t('duration.seconds', { seconds })
    }

    function formatStepTime(at) {
      if (!at || !Number.isFinite(at)) return '--:--:--'
      const d = new Date(at)
      const hh = String(d.getHours()).padStart(2, '0')
      const mm = String(d.getMinutes()).padStart(2, '0')
      const ss = String(d.getSeconds()).padStart(2, '0')
      return `${hh}:${mm}:${ss}`
    }

    function SpinnerIcon({ size = 14 }) {
      return h('svg', {
        className: 'ag-spinner',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2.2,
        strokeLinecap: 'round',
        'aria-hidden': true,
        focusable: false,
      },
      h('circle', { cx: 12, cy: 12, r: 9, opacity: 0.22 }),
      h('path', { d: 'M12 3a9 9 0 0 1 9 9' }))
    }

    function ChevronIcon({ size = 14 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
      }, h('path', { d: 'm6 9 6 6 6-6' }))
    }

    function normalizeDirectActivity(raw) {
      if (!raw || typeof raw !== 'object') return null
      const status = ['running', 'completed', 'killed', 'failed', 'interrupted'].includes(raw.status)
        ? raw.status
        : 'interrupted'
      const merged = new Map()
      if (Array.isArray(raw.tools)) {
        for (const item of raw.tools) {
          if (!item || typeof item !== 'object') continue
          const id = typeof item.id === 'string' && item.id !== '' ? item.id : ''
          const title = typeof item.title === 'string' ? item.title.trim() : ''
          const target = typeof item.target === 'string' ? item.target.trim() : ''
          if (!id || (!title && !target)) continue
          const toolStatus = ['pending', 'running', 'completed', 'failed'].includes(item.status)
            ? item.status
            : 'unknown'
          const updatedAt = typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0
          merged.set(id, { id, kind: item.kind, title: title || target, target, status: toolStatus, updatedAt })
        }
      }
      const tools = [...merged.values()]
      if (tools.length === 0) return null
      return {
        owner: typeof raw.owner === 'string' ? raw.owner : '',
        turn: typeof raw.turn === 'number' ? raw.turn : 0,
        step: typeof raw.step === 'number' ? raw.step : 0,
        status,
        tools,
        dropped: typeof raw.dropped === 'number' && Number.isFinite(raw.dropped) && raw.dropped > 0
          ? Math.floor(raw.dropped)
          : 0,
      }
    }

    function createDirectActivityStore() {
      const sessions = new Map()
      const listeners = new Map()
      const streams = new Map()
      let disposed = false

      const stepKey = (turn, step) => `${turn}:${step}`
      const fullKey = (sessionId, turn, step) => `${sessionId}\0${turn}:${step}`

      function sessionBucket(sessionId) {
        let bucket = sessions.get(sessionId)
        if (!bucket) {
          bucket = { checked: new Set(), requested: new Set(), loading: null, controller: null, byStep: new Map() }
          sessions.set(sessionId, bucket)
        }
        return bucket
      }

      function notify(sessionId, turn, step) {
        const set = listeners.get(fullKey(sessionId, turn, step))
        if (!set) return
        for (const fn of [...set]) fn()
      }

      function setRecord(sessionId, turn, step, value) {
        const bucket = sessionBucket(sessionId)
        const sk = stepKey(turn, step)
        bucket.byStep.set(sk, value)
        if (value && value.status !== 'running') bucket.checked.add(sk)
        notify(sessionId, turn, step)
      }

      function getSnapshot(sessionId, turn, step) {
        if (!sessionId) return undefined
        return sessions.get(sessionId)?.byStep.get(stepKey(turn, step))
      }

      function subscribe(sessionId, turn, step, listener) {
        const fk = fullKey(sessionId, turn, step)
        let set = listeners.get(fk)
        if (!set) {
          set = new Set()
          listeners.set(fk, set)
        }
        set.add(listener)
        return () => {
          set.delete(listener)
          if (set.size === 0) listeners.delete(fk)
        }
      }

      function ensureLoaded(sessionId, turn, step) {
        if (disposed || !sessionId) return
        const bucket = sessionBucket(sessionId)
        const sk = stepKey(turn, step)
        if (bucket.checked.has(sk)) return
        bucket.requested.add(sk)
        if (bucket.loading) return
        const controller = new AbortController()
        bucket.controller = controller
        const requested = new Set(bucket.requested)
        bucket.requested.clear()
        const url = `${ACTIVITY_ROUTE}?sessionId=${encodeURIComponent(sessionId)}`
        const task = requestJson(url, { signal: controller.signal })
          .then(raw => {
            if (disposed) return
            if (raw && typeof raw === 'object') {
              for (const [coord, entry] of Object.entries(raw)) {
                const parts = coord.split(':')
                if (parts.length !== 2) continue
                const tNum = Number(parts[0])
                const sNum = Number(parts[1])
                if (!Number.isSafeInteger(tNum) || !Number.isSafeInteger(sNum)) continue
                const normalized = normalizeDirectActivity(entry)
                if (normalized?.status === 'running' && bucket.checked.has(coord)) continue
                if (normalized && normalized.status !== 'running') bucket.checked.add(coord)
                if (!bucket.byStep.has(coord) || normalized !== null) {
                  bucket.byStep.set(coord, normalized)
                  notify(sessionId, tNum, sNum)
                }
              }
            }
            // A different step may settle while this historical request is in flight.
            for (const coord of requested) if (!raw?.[coord]) bucket.checked.add(coord)
          })
          .catch(() => {})
          .finally(() => {
            if (bucket.loading === task) {
              bucket.loading = null
              bucket.controller = null
              const pending = [...bucket.requested]
              bucket.requested.clear()
              for (const coord of pending) ensureLoaded(sessionId, ...coord.split(':').map(Number))
            }
          })
        bucket.loading = task
      }

      function watchLive(sessionId, turn, step) {
        if (disposed || !sessionId) return () => {}
        const fk = fullKey(sessionId, turn, step)
        const existing = streams.get(fk)
        if (existing) {
          existing.refs += 1
          return () => releaseStream(fk, existing)
        }
        const controller = new AbortController()
        const entry = { controller, refs: 1, stopped: false }
        streams.set(fk, entry)
        const url = `${ACTIVITY_ROUTE}?sessionId=${encodeURIComponent(sessionId)}&turn=${turn}&step=${step}&stream=1`

        void (async () => {
          try {
            const response = await fetch(url, {
              cache: 'no-store',
              headers: { accept: 'text/event-stream' },
              signal: controller.signal,
            })
            if (!response.ok || entry.stopped || disposed) return
            if (!response.body || typeof response.body.getReader !== 'function') {
              const text = await response.text()
              consumeSseChunk(text, payload => {
                setRecord(sessionId, turn, step, normalizeDirectActivity(payload))
              })
              return
            }
            const reader = response.body.getReader()
            const decoder = new TextDecoder('utf-8')
            let buffer = ''
            while (!entry.stopped && !disposed) {
              const { value, done } = await reader.read()
              if (done) break
              buffer += decoder.decode(value, { stream: true })
              const parts = buffer.split(/\r?\n\r?\n/)
              buffer = parts.pop() ?? ''
              for (const frame of parts) {
                consumeSseChunk(frame, payload => {
                  setRecord(sessionId, turn, step, normalizeDirectActivity(payload))
                })
              }
            }
            if (buffer.trim() !== '') {
              consumeSseChunk(buffer, payload => {
                setRecord(sessionId, turn, step, normalizeDirectActivity(payload))
              })
            }
          } catch {}
          finally {
            if (streams.get(fk) === entry) streams.delete(fk)
          }
        })()

        return () => releaseStream(fk, entry)
      }

      function releaseStream(fk, entry) {
        entry.refs -= 1
        if (entry.refs > 0) return
        entry.stopped = true
        try { entry.controller.abort() } catch {}
        if (streams.get(fk) === entry) streams.delete(fk)
      }

      function consumeSseChunk(frame, onPayload) {
        const dataLines = []
        for (const rawLine of frame.split(/\r?\n/)) {
          if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).trimStart())
        }
        if (dataLines.length === 0) return
        const raw = dataLines.join('\n')
        try {
          onPayload(JSON.parse(raw))
        } catch {}
      }

      function handleReset() {
        for (const bucket of sessions.values()) {
          bucket.checked.clear()
          bucket.requested.clear()
          bucket.loading = null
        }
      }

      function dispose() {
        disposed = true
        for (const entry of streams.values()) {
          entry.stopped = true
          try { entry.controller.abort() } catch {}
        }
        for (const bucket of sessions.values()) {
          try { bucket.controller?.abort() } catch {}
        }
        streams.clear()
        sessions.clear()
        listeners.clear()
      }

      return { getSnapshot, subscribe, ensureLoaded, watchLive, handleReset, dispose }
    }

    function providerOfRouteEvent(event) {
      if (!event || typeof event !== 'object') return ''
      if (event.type === 'request/header') return typeof event.data?.header?.config?.provider === 'string' ? event.data.header.config.provider : ''
      if (event.type === 'request/context') return typeof event.data?.provider === 'string' ? event.data.provider : ''
      if (event.type === 'assistant/message') return typeof event.data?.message?.source?.provider === 'string' ? event.data.message.source.provider : ''
      return ''
    }

    function createDirectActivityDefinitions() {
      const routeMatch = event => {
        const provider = providerOfRouteEvent(event)
        return provider ? { id: String(event.seq), role: 'start' } : null
      }
      const routeHintDefinition = {
        kind: ROUTE_HINT_KIND,
        match: {
          'request/header': routeMatch,
          'request/context': routeMatch,
          'assistant/message': routeMatch,
        },
        start(_context, match) {
          return { provider: providerOfRouteEvent(match.event) }
        },
        update(context) {
          return context.state
        },
        publication() {
          return 'none'
        },
      }

      // Anchor before the first answer or reasoning block, after the user and route.
      // A tool-first native step may have no text or thought at all.
      const forStep = event => Number.isSafeInteger(event.data?.turn) && Number.isSafeInteger(event.data?.step)
        ? {id: event.data.turn + ':' + event.data.step, role:'start'} : null
      const directActivityDefinition = {
        kind:DIRECT_ACTIVITY_NODE_KIND, target:'chat',
        match: {
          'assistant/live-chunk': e => e.data?.chunk?.type === 'block-start' && ['text', 'reasoning', 'tool-call'].includes(e.data.chunk.blockType) ? forStep(e) : null,
          'assistant/message': forStep, 'assistant/attempt': forStep,
        },
        start(_context, match, reader) {
          const e=match.event
          return { turn:e.data.turn, step:e.data.step, anchor:e.seq-0.01,
            provider:providerOfRouteEvent(e) || reader.previous(ROUTE_HINT_KIND)?.state?.provider || '',
            settled:e.type!=='assistant/live-chunk' }
        },
        update(context,match) {
          if(match.event.type==='assistant/live-chunk') return context.state
          return {...context.state,provider:providerOfRouteEvent(match.event)||context.state.provider,settled:true}
        },
        buildViewNode(context) {
          const state=context.state, current=context.current.get('chat')
          if(state?.provider!==DIRECT_PROVIDER_ID) return current ? {...current,visibility:'hidden'} : null
          return {key:context.key,kind:DIRECT_ACTIVITY_NODE_KIND,id:context.id,target:'chat',anchorSeq:state.anchor,
            location:context.start.location,visibility:'visible',groupTree:'turn',data:state}
        },
      }

      return { routeHintDefinition, directActivityDefinition }
    }

    // Same display boundary as native Chat: never render a partial or complete leading signature.
    function visibleThought(block) {
      if (block.kind !== 'reasoning') return ''
      const text = block.text, tag = '<signature>', endTag = '</signature>'
      if (tag.startsWith(text)) return ''
      if (!text.startsWith(tag)) return text
      const end = text.indexOf(endTag, tag.length)
      return end < 0 ? '' : text.slice(end + endTag.length).replace(/^(?:\r?\n)+/, '')
    }
    const noStep = { subscribe: () => () => {}, getSnapshot: () => undefined }
    const fileActions = new Set(['read', 'edit', 'move', 'delete'])
    function toolCaption(tool, cwd, t) {
      if (!fileActions.has(tool.kind) && !['execute', 'fetch', 'search'].includes(tool.kind)) {
        return [tool.title, tool.title.includes(tool.target) ? '' : tool.target]
      }
      let detail = tool.target || tool.title
      if (fileActions.has(tool.kind) && tool.target) {
        const normalize = path => path.replace(/^\/(?=[a-z]:[\\/])/i, '').replaceAll('\\', '/')
        const path = normalize(detail), root = normalize(cwd || '').replace(/\/$/, '') + '/'
        const fold = value => /^[a-z]:\//i.test(path) ? value.toLowerCase() : value
        if (cwd && fold(path).startsWith(fold(root))) detail = path.slice(root.length)
        else if (/^(?:[a-z]:\/|\/)/i.test(path)) detail = path.split('/').pop() || path
      }
      return [t(`direct.${tool.kind}`), detail]
    }

    // Follow new evidence while running, unless the reader scrolled up in this pane.
    function ProcessPane({ className, revision, running, children }) {
      const pane = useRef(null), pinned = useRef(true)
      React.useLayoutEffect(() => {
        if (running && pinned.current && pane.current) pane.current.scrollTop = pane.current.scrollHeight
      }, [running, revision])
      return h('div', { className, ref: pane, onScroll: e => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8
      } }, children)
    }

    function DirectActivityNodeView(props) {
      const { sessionId, node } = props
      if (!sessionId || node.data.provider !== DIRECT_PROVIDER_ID) return null
      return h(DirectProcess, { ...props, key: `${sessionId}:${node.id}` })
    }

    function DirectProcess({ sessionId, node, activityStore, cwd, renderFactorySlot, t }) {
      const { turn, step, settled } = node.data
      // Chat publishes the same exact step for both live tokens and historical messages.
      // Subscribe to its display text, not to the current model picker or another session.
      const source = node.location.kind === 'step' ? node.location.step.data.source('assistant-step') : noStep
      const getThought = useCallback(() => (source.getSnapshot()?.blocks || []).map(visibleThought).filter(text => text.trim()).join('\n\n'), [source])
      const thought = React.useSyncExternalStore(source.subscribe, getThought)
      const subscribe = useCallback(fn => activityStore.subscribe(sessionId, turn, step, fn), [activityStore, sessionId, turn, step])
      const getRecord = useCallback(() => activityStore.getSnapshot(sessionId, turn, step), [activityStore, sessionId, turn, step])
      const record = React.useSyncExternalStore(subscribe, getRecord)
      // The first native receipt can settle its DSH step while the same ACP prompt still runs.
      const watch = !settled || record?.status === 'running'
      useEffect(() => {
        if (watch) return activityStore.watchLive(sessionId, turn, step)
        activityStore.ensureLoaded(sessionId, turn, step)
      }, [activityStore, sessionId, turn, step, watch])

      // This disclosure belongs to the Antigravity step, independent of global work-detail settings.
      const [expanded, setExpanded] = useState(true), bodyId = React.useId()
      const tools = record?.tools || [], running = record ? record.status === 'running' : !settled
      if (!thought && !tools.length) return null
      const title = t(thought ? (tools.length ? 'direct.both' : 'direct.thought') : 'direct.tools')
      return h('div', { className: 'ag-da', 'data-antigravity-activity': 'true', 'data-turn': turn, 'data-step': step },
        h('button', { type: 'button', className: 'ag-da-head', 'data-tone': record?.status,
          'aria-expanded': expanded, 'aria-controls': bodyId, 'aria-label': t(expanded ? 'direct.collapseAria' : 'direct.expandAria', { title }),
          onClick: () => setExpanded(v => !v) },
        h('span', { className: 'ag-da-lead', 'aria-hidden': true }, h('span', { className: 'ag-da-chev' }, h(ChevronIcon, { size: 14 }))),
        h('span', { className: 'ag-da-label' }, title),
        tools.length > 0 && h('span', { className: 'ag-da-count' }, t('direct.count', { count: tools.length + record.dropped }))),
        expanded && h('div', { id: bodyId, className: 'ag-da-body' },
          thought && h(ProcessPane, { className: 'ag-da-thought', revision: thought, running },
            renderFactorySlot('conversation.chat.reasoning.content', { text: thought, running }, { fallback: thought })),
          tools.length > 0 && h(ProcessPane, { className: 'ag-da-tools', revision: record, running },
            record.dropped > 0 && h('div', { className: 'ag-dropped' }, t('direct.dropped', { count: record.dropped })),
            tools.map(tool => {
              const [label, detail] = toolCaption(tool, cwd, t)
              const state = tool.status === 'completed' ? 'card.status.completed' : tool.status === 'failed' ? 'card.status.failed'
                : running && tool.status === 'running' ? 'card.status.running' : running && tool.status === 'pending' ? 'direct.pending' : 'direct.unconfirmed'
              return h('div', { key: tool.id, className: 'ag-da-row', 'data-tool-id': tool.id, 'data-status': tool.status },
                h('span', { className: 'ag-da-row-state', 'aria-hidden': true }, running && tool.status === 'running'
                  ? h(SpinnerIcon, { size: 12 }) : h('span', { className: 'ag-da-dot', 'data-status': tool.status })),
                h('span', { className: 'ag-da-row-title', title: tool.title }, label),
                detail && h('span', { className: 'ag-da-row-target', title: tool.target || detail }, detail),
                h('span', { className: 'ag-da-count' }, t(state)))
            }))))
    }

    function installDirectActivity(ctx) {
      const mount = scope => {
        if (!scope?.uiConversation?.events || !scope?.slots) return
        const activityStore = createDirectActivityStore()
        const { routeHintDefinition, directActivityDefinition } = createDirectActivityDefinitions()

        scope.effect(() => scope.uiConversation.events.register(routeHintDefinition), 'antigravity-acp direct route hint')
        scope.effect(() => scope.uiConversation.events.register(directActivityDefinition), 'antigravity-acp direct activity node')
        scope.slots.inject('conversation.chat.node', () => scope.slots.register({
          name: 'conversation.chat.node',
          key: DIRECT_ACTIVITY_NODE_KIND,
          locale: NS,
          inject: () => ({ activityStore }),
        }, DirectActivityNodeView))
        if (typeof scope.on === 'function') {
          scope.on('connection/reset', () => activityStore.handleReset())
        }
        scope.effect(() => () => activityStore.dispose(), 'antigravity-acp direct activity store')
      }

      if (typeof ctx.inject === 'function') {
        ctx.inject(['uiConversation'], mount)
      } else if (ctx.uiConversation) {
        mount(ctx)
      }
    }

    function stepKindLabel(kind, t) {
      if (!kind) return t('step.kind.info')
      const normalized = kind.toLowerCase()
      return KNOWN_STEP_KINDS.has(normalized) ? t(`step.kind.${normalized}`) : kind
    }

    function useFallbackDisclosure() {
      const [expanded, setExpanded] = useState(false)
      const toggle = useCallback(() => setExpanded(value => !value), [])
      return { expanded, setExpanded, toggle }
    }

    function createToolCard(defaultKillJob) {
      return function AntigravityToolCard(props) {
        const { sessionId, phase, block, useDisclosure, inspect, t } = props
        const killJob = typeof props.killJob === 'function' ? props.killJob : defaultKillJob
        const disclosure = typeof useDisclosure === 'function' ? useDisclosure() : useFallbackDisclosure()
        const { expanded, toggle } = disclosure

        const isResult = phase === 'result' || Boolean(block && block.kind === 'tool-result')
        const isToolError = isResult && block?.isError === true
        const description = extractDescription(block)
        const resultText = isResult ? extractResultText(block) : ''
        const jobId = isResult && !isToolError ? extractJobId(resultText) : null
        const targetKey = sessionId && jobId ? `${sessionId}\0${jobId}` : ''

        const [pollTrigger, setPollTrigger] = useState(0)
        const [traceState, setTraceState] = useState({
          key: '',
          status: 'idle', // idle | loading | ready | missing | error
          data: null,
          error: null,
          updatedAt: 0,
        })
        const [killState, setKillState] = useState({ key: '', pending: false, error: null })
        const mountedRef = useRef(true)
        const activeKeyRef = useRef(targetKey)
        activeKeyRef.current = targetKey

        useEffect(() => {
          mountedRef.current = true
          return () => { mountedRef.current = false }
        }, [])

        // Reset kill feedback when switching session or job.
        useEffect(() => {
          setKillState(prev => prev.key === targetKey ? prev : { key: targetKey, pending: false, error: null })
        }, [targetKey])

        // Serial polling loop: ~1s while running; stops on unmount, switch, null (legacy), settled, or error.
        useEffect(() => {
          if (!targetKey) {
            setTraceState({ key: '', status: 'idle', data: null, error: null, updatedAt: 0 })
            return undefined
          }

          let cancelled = false
          let timerId = null
          let controller = null

          setTraceState(prev => prev.key === targetKey
            ? { ...prev, status: prev.data ? 'ready' : 'loading', error: null }
            : { key: targetKey, status: 'loading', data: null, error: null, updatedAt: 0 })

          const url = `${TRACE_ROUTE}?sessionId=${encodeURIComponent(sessionId)}&jobId=${encodeURIComponent(jobId)}`

          async function pollOnce() {
            if (cancelled) return
            controller = new AbortController()
            try {
              const raw = await requestJson(url, { signal: controller.signal })
              if (cancelled) return
              const now = Date.now()
              if (raw === null) {
                setTraceState({ key: targetKey, status: 'missing', data: null, error: null, updatedAt: now })
                return
              }
              const trace = normalizeTrace(raw)
              if (trace === null) {
                setTraceState({ key: targetKey, status: 'missing', data: null, error: null, updatedAt: now })
                return
              }
              setTraceState({ key: targetKey, status: 'ready', data: trace, error: null, updatedAt: now })
              if (trace.status === 'running' && !cancelled) {
                timerId = setTimeout(pollOnce, POLL_INTERVAL_MS)
              }
            } catch (err) {
              if (cancelled || controller.signal.aborted || err?.name === 'AbortError') return
              const message = err && err.message ? err.message : String(err)
              setTraceState(prev => prev.key === targetKey
                ? { ...prev, status: 'error', error: message, updatedAt: Date.now() }
                : { key: targetKey, status: 'error', data: null, error: message, updatedAt: Date.now() })
            }
          }

          void pollOnce()

          return () => {
            cancelled = true
            if (timerId !== null) clearTimeout(timerId)
            if (controller) controller.abort()
          }
        }, [targetKey, sessionId, jobId, pollTrigger])

        const effectiveTrace = traceState.key === targetKey ? traceState.data : null
        const effectiveStatus = traceState.key === targetKey ? traceState.status : (targetKey ? 'loading' : 'idle')
        const effectiveError = traceState.key === targetKey ? traceState.error : null
        const effectiveKill = killState.key === targetKey ? killState : { key: targetKey, pending: false, error: null }

        const isRunning = effectiveTrace?.status === 'running'
        const isStarting = phase === 'preparing' || phase === 'start' || (!isResult && !isToolError)
        const steps = effectiveTrace?.steps || []
        const latestStep = steps.length > 0 ? steps[steps.length - 1] : null

        const now = traceState.updatedAt || Date.now()
        const startedAt = effectiveTrace?.startedAt || 0
        const lastStepAt = latestStep?.at || 0
        const lastActivityAt = lastStepAt || startedAt
        const elapsedMs = startedAt > 0
          ? Math.max(0, (isRunning ? now : Math.max(lastStepAt, startedAt)) - startedAt)
          : 0
        const quietMs = isRunning && lastActivityAt > 0 ? Math.max(0, now - lastActivityAt) : 0
        const isQuietLong = isRunning && quietMs >= QUIET_WAIT_MS

        const handleRetry = useCallback(event => {
          event.stopPropagation()
          setPollTrigger(n => n + 1)
        }, [])

        const handleStop = useCallback(async event => {
          event.stopPropagation()
          if (!sessionId || !jobId || effectiveKill.pending) return
          const snapKey = targetKey
          setKillState({ key: snapKey, pending: true, error: null })
          const res = await killJob(sessionId, jobId)
          if (!mountedRef.current || activeKeyRef.current !== snapKey) return
          if (res.ok) {
            setKillState({ key: snapKey, pending: false, error: null })
            setPollTrigger(n => n + 1)
          } else {
            const msg = res.error === 'jobs-unavailable'
              ? t('card.stopUnavailable')
              : res.error
                ? t('card.stopFailed', { message: res.error })
                : t('card.stopFailedGeneric')
            setKillState({ key: snapKey, pending: false, error: msg })
          }
        }, [sessionId, jobId, targetKey, effectiveKill.pending, killJob, t])

        const title = effectiveTrace?.title || description || jobId || ''
        const statusTone = isToolError
          ? 'failed'
          : isStarting
            ? 'running'
            : effectiveTrace
              ? effectiveTrace.status
              : effectiveStatus === 'error'
                ? 'failed'
                : 'idle'

        const statusLabel = isToolError
          ? t('card.startFailed')
          : phase === 'preparing'
            ? t('card.preparing')
            : phase === 'start'
              ? t('card.dispatching')
              : effectiveTrace
                ? t(`card.status.${effectiveTrace.status}`)
                : effectiveStatus === 'missing'
                  ? t('card.noTrace')
                  : effectiveStatus === 'loading'
                    ? t('card.loading')
                    : ''

        let summaryText = ''
        let summaryTone = 'normal'
        if (isToolError) {
          summaryText = firstLine(resultText) || t('card.startFailed')
          summaryTone = 'error'
        } else if (phase === 'preparing') {
          summaryText = t('card.preparing')
        } else if (phase === 'start') {
          summaryText = t('card.dispatching')
        } else if (!jobId) {
          summaryText = firstLine(resultText) || t('card.noJobId')
        } else if (effectiveTrace) {
          if (effectiveTrace.status === 'failed' && effectiveTrace.detail) {
            summaryText = firstLine(effectiveTrace.detail)
            summaryTone = 'error'
          } else if (latestStep && latestStep.text) {
            const baseAction = `${stepKindLabel(latestStep.kind, t)}: ${firstLine(latestStep.text)}`
            summaryText = isQuietLong
              ? `${baseAction} · ${t('card.waitingLong', { duration: formatDuration(quietMs, t) })}`
              : baseAction
            if (isQuietLong) summaryTone = 'warn'
          } else if (isRunning) {
            summaryText = isQuietLong
              ? t('card.waitingLong', { duration: formatDuration(quietMs, t) })
              : t('card.waitingFirst')
            if (isQuietLong) summaryTone = 'warn'
          } else if (effectiveTrace.detail) {
            summaryText = firstLine(effectiveTrace.detail)
          } else {
            summaryText = t('card.noStepsSettled')
          }
        } else if (effectiveStatus === 'missing') {
          summaryText = t('card.noTraceSummary')
        } else if (effectiveStatus === 'loading') {
          summaryText = t('card.loading')
        } else if (effectiveError) {
          summaryText = t('card.fetchFailed', { message: effectiveError })
          summaryTone = 'error'
        }

        const expandable = !isStarting
        const showSpinner = !effectiveError && (isStarting || isRunning || (effectiveStatus === 'loading' && !effectiveTrace))

        return h('div', {
          className: 'ag-card',
          'data-antigravity-card': 'true',
          'data-status': statusTone,
          'data-job-id': jobId || undefined,
        },
        h('div', { className: 'ag-card-head' },
          h('button', {
            type: 'button',
            className: 'ag-card-toggle',
            disabled: !expandable,
            'aria-expanded': expandable ? expanded : undefined,
            'aria-label': expandable ? t(expanded ? 'card.collapseAria' : 'card.expandAria') : undefined,
            onClick: expandable ? toggle : undefined,
          },
          h('div', { className: 'ag-card-top' },
            h('span', { className: 'ag-card-lead', 'aria-hidden': true },
              showSpinner ? h(SpinnerIcon, { size: 14 }) : h('span', { className: 'ag-dot', 'data-tone': statusTone })),
            h('span', { className: 'ag-brand' }, t('brand')),
            title && h('span', { className: 'ag-title', title }, title),
            statusLabel && h('span', { className: 'ag-pill', 'data-tone': statusTone }, statusLabel),
            effectiveTrace?.model && h('span', { className: 'ag-pill', title: `${t('card.modelLabel')}: ${effectiveTrace.model}` }, effectiveTrace.model),
            effectiveTrace?.level && h('span', { className: 'ag-pill', title: `${t('card.levelLabel')}: ${effectiveTrace.level}` }, effectiveTrace.level)),
          summaryText && h('div', { className: 'ag-card-sub', 'data-tone': summaryTone },
            h('span', { className: 'ag-sub-text', title: summaryText }, summaryText))),
          h('div', { className: 'ag-card-actions' },
            elapsedMs > 0 && h('span', { className: 'ag-duration' }, formatDuration(elapsedMs, t)),
            isRunning && sessionId && jobId && h('button', {
              type: 'button',
              className: 'ag-btn sm danger',
              disabled: effectiveKill.pending,
              'aria-label': t('card.stopAria'),
              onClick: handleStop,
            }, t(effectiveKill.pending ? 'card.stopping' : 'card.stop')),
            expandable && h('button', {
              type: 'button',
              className: 'ag-chevron',
              'aria-expanded': expanded,
              'aria-label': t(expanded ? 'card.collapseAria' : 'card.expandAria'),
              onClick: toggle,
            }, h(ChevronIcon, { size: 14 })))),
        effectiveKill.error && h('div', { className: 'ag-card-inline-alert', role: 'alert' },
          h('span', null, effectiveKill.error)),
        effectiveError && !expanded && h('div', { className: 'ag-card-inline-alert', role: 'alert' },
          h('span', null, t('card.fetchFailed', { message: effectiveError })),
          h('button', { type: 'button', className: 'ag-btn sm', onClick: handleRetry }, t('card.retry'))),
        expandable && expanded && h('div', { className: 'ag-card-body' },
          h('div', { className: 'ag-meta-row' },
            jobId && h('span', null, `${t('card.jobIdLabel')}: `, h('span', { className: 'ag-mono' }, jobId)),
            effectiveTrace?.model && h('span', null, `${t('card.modelLabel')}: ${effectiveTrace.model}`),
            effectiveTrace?.level && h('span', null, `${t('card.levelLabel')}: ${effectiveTrace.level}`)),
          effectiveError && h('div', { className: 'ag-alert', role: 'alert' },
            h('span', null, t('card.fetchFailed', { message: effectiveError })),
            h('button', { type: 'button', className: 'ag-btn sm', onClick: handleRetry }, t('card.retry'))),
          isToolError && resultText && h('div', { className: 'ag-detail-box', 'data-tone': 'error' }, resultText),
          effectiveTrace?.detail && h('div', {
            className: 'ag-detail-box',
            'data-tone': effectiveTrace.status === 'failed' ? 'error' : undefined,
          }, effectiveTrace.detail),
          effectiveStatus === 'missing' && h('div', { className: 'ag-status-row' },
            h('span', { className: 'ag-empty' }, t('card.noTraceSummary')),
            h('button', { type: 'button', className: 'ag-btn sm', onClick: handleRetry }, t('card.refresh'))),
          effectiveTrace && effectiveTrace.dropped > 0 && h('div', { className: 'ag-dropped' },
            t('card.dropped', { count: effectiveTrace.dropped })),
          effectiveTrace && (steps.length > 0
            ? h('div', { className: 'ag-steps' },
              steps.map((step, index) => h('div', { className: 'ag-step', key: `${step.at}-${index}` },
                h('span', { className: 'ag-step-time' }, formatStepTime(step.at)),
                h('span', { className: 'ag-step-kind', 'data-kind': step.kind.toLowerCase() }, stepKindLabel(step.kind, t)),
                h('span', { className: 'ag-step-text' }, step.text))))
            : h('div', { className: 'ag-empty' }, t(isRunning ? 'card.noStepsRunning' : 'card.noStepsSettled'))),
          isQuietLong && h('div', { className: 'ag-field-warn', role: 'status' },
            `${t('card.waitingLong', { duration: formatDuration(quietMs, t) })} ${t('card.waitingNote')}`),
          !effectiveTrace && !isToolError && resultText && h('div', { className: 'ag-detail-box' },
            `${t('card.rawOutput')}: ${resultText}`),
          h('div', { className: 'ag-card-footer' },
            h('span', null, t('card.settingsHint')),
            typeof inspect === 'function' && h('button', {
              type: 'button',
              className: 'ag-btn sm',
              onClick: inspect,
            }, t('card.inspect')))))
      }
    }

    function AntigravitySettingsRow({ t }) {
      const idPrefix = typeof React.useId === 'function' ? React.useId() : NS
      const modelSelectId = `${idPrefix}-model`
      const levelSelectId = `${idPrefix}-level`
      const [open, setOpen] = useState(false)
      const [phase, setPhase] = useState('idle') // idle | inspecting | ready | error
      const [saved, setSaved] = useState({ model: '', level: '' })
      const [catalog, setCatalog] = useState(null)
      const [draftModel, setDraftModel] = useState('')
      const [draftLevel, setDraftLevel] = useState('')
      const [previewing, setPreviewing] = useState(false)
      const [saving, setSaving] = useState(false)
      const [error, setError] = useState(null) // { action: 'inspect'|'preview'|'save', message: string } | null
      const [notice, setNotice] = useState('')

      const controllerRef = useRef(null)
      const seqRef = useRef(0)
      const mountedRef = useRef(true)

      const abortPending = useCallback(() => {
        seqRef.current += 1
        if (controllerRef.current) {
          controllerRef.current.abort()
          controllerRef.current = null
        }
      }, [])

      useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          abortPending()
        }
      }, [abortPending])

      const postSettings = useCallback(async (payload, signal) => {
        const raw = await requestJson(SETTINGS_ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal,
        })
        return normalizeSettings(raw)
      }, [])

      const runInspect = useCallback(async () => {
        abortPending()
        const seq = seqRef.current
        const controller = new AbortController()
        controllerRef.current = controller
        setPhase('inspecting')
        setPreviewing(false)
        setSaving(false)
        setError(null)
        setNotice('')
        try {
          const next = await postSettings({ action: 'inspect' }, controller.signal)
          if (!mountedRef.current || seq !== seqRef.current) return
          setSaved(next.saved)
          setCatalog(next.catalog)
          setDraftModel(next.saved.model)
          setDraftLevel(next.saved.level)
          setPhase('ready')
        } catch (err) {
          if (!mountedRef.current || seq !== seqRef.current || err?.name === 'AbortError') return
          setPhase('error')
          setError({ action: 'inspect', message: err && err.message ? err.message : String(err) })
        }
      }, [abortPending, postSettings])

      const runPreview = useCallback(async nextModel => {
        abortPending()
        const seq = seqRef.current
        const controller = new AbortController()
        controllerRef.current = controller
        setPreviewing(true)
        setError(null)
        setNotice('')
        try {
          const next = await postSettings({ action: 'preview', model: nextModel }, controller.signal)
          if (!mountedRef.current || seq !== seqRef.current) return
          setCatalog(next.catalog)
          setPreviewing(false)
        } catch (err) {
          if (!mountedRef.current || seq !== seqRef.current || err?.name === 'AbortError') return
          setPreviewing(false)
          setError({ action: 'preview', message: err && err.message ? err.message : String(err) })
        }
      }, [abortPending, postSettings])

      const runSave = useCallback(async () => {
        if (previewing || saving || phase !== 'ready') return
        abortPending()
        const seq = seqRef.current
        const controller = new AbortController()
        controllerRef.current = controller
        setSaving(true)
        setError(null)
        setNotice('')
        try {
          const next = await postSettings({ action: 'save', model: draftModel, level: draftLevel }, controller.signal)
          if (!mountedRef.current || seq !== seqRef.current) return
          setSaved(next.saved)
          setCatalog(next.catalog)
          setDraftModel(next.saved.model)
          setDraftLevel(next.saved.level)
          setSaving(false)
          setNotice(t('settings.saved'))
        } catch (err) {
          if (!mountedRef.current || seq !== seqRef.current || err?.name === 'AbortError') return
          setSaving(false)
          setError({ action: 'save', message: err && err.message ? err.message : String(err) })
        }
      }, [abortPending, draftLevel, draftModel, phase, postSettings, previewing, saving, t])

      const handleToggleOpen = useCallback(() => {
        if (open) {
          abortPending()
          setOpen(false)
          setPreviewing(false)
          setSaving(false)
          setNotice('')
        } else {
          setOpen(true)
          void runInspect()
        }
      }, [abortPending, open, runInspect])

      const handleModelChange = useCallback(event => {
        const nextModel = event.target.value
        setDraftModel(nextModel)
        setDraftLevel('')
        setNotice('')
        void runPreview(nextModel)
      }, [runPreview])

      const handleLevelChange = useCallback(event => {
        setDraftLevel(event.target.value)
        setNotice('')
        if (error?.action === 'save') setError(null)
      }, [error])

      const handleReset = useCallback(() => {
        const modelChanged = draftModel !== saved.model
        setDraftModel(saved.model)
        setDraftLevel(saved.level)
        setNotice('')
        setError(null)
        if (modelChanged) void runPreview(saved.model)
      }, [draftModel, runPreview, saved.level, saved.model])

      const handleRetry = useCallback(() => {
        if (error?.action === 'preview') void runPreview(draftModel)
        else if (error?.action === 'save') void runSave()
        else void runInspect()
      }, [draftModel, error, runInspect, runPreview, runSave])

      const modelAxis = catalog?.model || { currentValue: '', options: [] }
      const levelAxis = catalog?.level || { currentValue: '', options: [] }

      const modelUnsupported = draftModel !== '' && !modelAxis.options.some(o => o.value === draftModel)
      const levelUnsupported = draftLevel !== '' && !levelAxis.options.some(o => o.value === draftLevel)
      const hasModelOptions = modelAxis.options.length > 0
      const hasLevelOptions = levelAxis.options.length > 0
      const isDirty = draftModel !== saved.model || draftLevel !== saved.level
      const previewFailed = error?.action === 'preview'

      const currentModelDisplay = useMemo(
        () => resolveAxisName(modelAxis, modelAxis.currentValue),
        [modelAxis],
      )
      const currentLevelDisplay = useMemo(
        () => resolveAxisName(levelAxis, levelAxis.currentValue),
        [levelAxis],
      )

      const errorText = error
        ? t(error.action === 'preview' ? 'settings.previewFailed'
          : error.action === 'save' ? 'settings.saveFailed'
            : 'settings.inspectFailed', { message: error.message })
        : ''

      return h('div', { className: 'ag-settings', 'data-antigravity-settings': 'true' },
        h('div', { className: 'ag-settings-head' },
          h('div', { className: 'ag-settings-text' },
            h('div', { className: 'ag-settings-title' }, t('settings.title')),
            h('div', { className: 'ag-settings-desc' }, t('settings.subtitle'))),
          h('button', {
            type: 'button',
            className: 'ag-btn selector',
            'aria-expanded': open,
            onClick: handleToggleOpen,
          },
          t(open ? 'settings.close' : 'settings.open'),
          h(ChevronIcon, { size: 14 }))),
        open && h('div', { className: 'ag-settings-panel' },
          phase === 'inspecting' && h('div', { className: 'ag-status-row', role: 'status' },
            h(SpinnerIcon, { size: 14 }),
            h('span', null, t('settings.inspecting'))),
          error && h('div', { className: 'ag-alert', role: 'alert' },
            h('span', null, errorText),
            h('button', {
              type: 'button',
              className: 'ag-btn sm',
              disabled: phase === 'inspecting' || previewing || saving,
              onClick: handleRetry,
            }, t('settings.retry'))),
          phase === 'ready' && h(React.Fragment, null,
            h('div', { className: 'ag-field' },
              h('label', { className: 'ag-field-label', htmlFor: modelSelectId }, t('settings.modelLabel')),
              h('select', {
                id: modelSelectId,
                className: 'ag-select',
                value: draftModel,
                disabled: saving || (!hasModelOptions && !modelUnsupported),
                onChange: handleModelChange,
              },
              h('option', { value: '' }, t('settings.cliDefault')),
              modelUnsupported && h('option', { value: draftModel }, t('settings.unsupportedOption', { value: draftModel })),
              modelAxis.options.map(option => h('option', { key: option.value, value: option.value }, option.name))),
              currentModelDisplay && h('div', { className: 'ag-field-hint' }, t('settings.currentCli', { value: currentModelDisplay })),
              !hasModelOptions && h('div', { className: 'ag-field-hint' }, t('settings.noModelOptions')),
              modelUnsupported && h('div', { className: 'ag-field-warn', role: 'status' },
                t('settings.unsupportedModelHint', { value: draftModel }))),
            h('div', { className: 'ag-field' },
              h('label', { className: 'ag-field-label', htmlFor: levelSelectId }, t('settings.levelLabel')),
              previewing
                ? h('div', { className: 'ag-status-row', role: 'status' },
                  h(SpinnerIcon, { size: 14 }),
                  h('span', null, t('settings.previewing')))
                : h('select', {
                  id: levelSelectId,
                  className: 'ag-select',
                  value: draftLevel,
                  disabled: saving || previewFailed || (!hasLevelOptions && !levelUnsupported),
                  onChange: handleLevelChange,
                },
                h('option', { value: '' }, t('settings.cliDefault')),
                levelUnsupported && h('option', { value: draftLevel }, t('settings.unsupportedOption', { value: draftLevel })),
                levelAxis.options.map(option => h('option', { key: option.value, value: option.value }, option.name))),
              !previewing && currentLevelDisplay && h('div', { className: 'ag-field-hint' },
                t('settings.currentCli', { value: currentLevelDisplay })),
              !previewing && !previewFailed && !hasLevelOptions && h('div', { className: 'ag-field-hint' },
                t('settings.noLevelOptions')),
              !previewing && levelUnsupported && h('div', { className: 'ag-field-warn', role: 'status' },
                t('settings.unsupportedLevelHint', { value: draftLevel }))),
            h('div', { className: 'ag-settings-footer' },
              h('div', {
                className: 'ag-settings-note',
                'data-tone': notice ? 'success' : undefined,
                role: 'status',
              }, notice || t('settings.scopeNote')),
              h('div', { className: 'ag-settings-buttons' },
                h('button', {
                  type: 'button',
                  className: 'ag-btn',
                  disabled: previewing || saving,
                  onClick: () => { void runInspect() },
                }, t('settings.refresh')),
                isDirty && h('button', {
                  type: 'button',
                  className: 'ag-btn',
                  disabled: previewing || saving,
                  onClick: handleReset,
                }, t('settings.reset')),
                h('button', {
                  type: 'button',
                  className: 'ag-btn primary',
                  disabled: !isDirty || previewing || saving || previewFailed,
                  onClick: () => { void runSave() },
                }, t(saving ? 'settings.saving' : 'settings.save')))))))
    }

    return {
      inject: ['slots', 'locale', 'jobs'],
      apply(ctx) {

        async function killJob(sessionId, jobId) {
          const jobs = ctx.jobs
          if (!jobs || typeof jobs.kill !== 'function') {
            return { ok: false, error: 'jobs-unavailable' }
          }
          try {
            const result = await jobs.kill(sessionId, jobId)
            if (result && result.ok === true) return { ok: true, value: result.value }
            const message = typeof result?.error?.message === 'string' && result.error.message.trim() !== ''
              ? result.error.message.trim()
              : typeof result?.error?.code === 'string' && result.error.code.trim() !== ''
                ? result.error.code.trim()
                : typeof result?.error === 'string' && result.error.trim() !== ''
                  ? result.error.trim()
                  : ''
            return { ok: false, error: message }
          } catch (err) {
            return { ok: false, error: err && err.message ? err.message : String(err) }
          }
        }

        const AntigravityToolCard = createToolCard(killJob)

        ctx.effect(() => ctx.locale.register(NS, copy), 'antigravity-acp dictionaries')
        ctx.effect(() => installStyles(), 'antigravity-acp styles')
        ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
          name: 'tool.call.toolview',
          key: 'subagent_antigravity',
          locale: NS,
          inject: () => ({ killJob }),
        }, AntigravityToolCard))
        ctx.slots.inject('settings.general.item', () => ctx.slots.register({
          name: 'settings.general.item',
          id: NS,
          order: 68,
          locale: NS,
        }, AntigravitySettingsRow))
        installDirectActivity(ctx)
      },
    }
  },
})
