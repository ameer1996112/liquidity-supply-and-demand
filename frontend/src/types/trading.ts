// Trading Signal Types - Mapped to Supabase `trading_signals` table
// CRITICAL: These field names must match the database schema exactly

export type SignalSide = 'buy' | 'sell' | 'BUY' | 'SELL';

// High-level action coming from TradingView / backend
export type SignalActionType =
  | 'entry'
  | 'exit'
  | 'close_all'
  | 'modify'
  | 'cancel';
export type SignalStatus =
  | 'active' // Live trade
  | 'open' // normalizeSignal lowercases the database value OPEN
  | 'closed' // Trade completed
  | 'filtered' // Pre-execution filter
  | 'symbol_blacklisted' // Worker-side symbol whitelist block, shown as filtered in UI
  | 'ai_rejected' // AI veto
  | 'model_error' // ML model unavailable/invalid inference
  | 'executed' // Legacy: filled
  | 'pending' // Awaiting execution
  | 'failed' // Execution failed
  | 'PENDING'
  | 'OPEN'
  | 'CLOSED'
  | 'CANCELLED'
  | 'ERROR';

export type TradingMode = 'LIVE' | 'PAPER' | 'DRY_RUN';

// AI Reasoning - structured JSON from the AI model
export interface AIReasoning {
  zone_id?: number;
  zone_type?: 'demand' | 'supply';
  zone_grade?: string;
  zone_score?: number;
  entry_model?: string;
  liquidity_swept?: boolean;
  target_swept?: boolean;
  caused_sweep?: boolean;
  is_accuracy?: boolean;
  session?: number;
  trend?: number;
  htf_trend?: number;
  rsi?: number;
  rvol?: number;
  adx?: number;
  atr_ratio?: number;
  base_quality?: number;
  departure_strength?: number;
  liquidity_distance?: number;
  liquidity_spread?: number;
  liquidity_distance_pips?: number;
  liquidity_spread_pips?: number;
  return_strength?: number;
  guardian_liq_sweep?: boolean;
  guardian_arrival?: string;
  guardian_structure_break?: boolean;
  // v9.1 Ensemble Brain – must match backend worker ai_result (src/worker.py, src/ai/brain.py)
  decision?: string; // "GO" | "NO_GO"
  reason?: string;
  rf_prob?: number; // 0–1 from RF model
  rf_threshold?: number; // 0-1 effective threshold used by RF gate
  rf_note?: string;
  narrative?: string; // Market narrative from adapters/market_data
  rules?: string[]; // RAG-retrieved rule strings
  llm_status?: 'ok' | 'skipped' | 'error';
  llm_model_used?: string | null;
  llm_error_code?: string | null;
  llm_error_message_short?: string | null;
  llm_error_raw?: string | null;
  decision_trace?: {
    rf_probability_raw?: number;
    rf_probability_pct?: number;
    threshold_raw?: number;
    threshold_pct?: number;
    predicted_class?: string | number;
    class_mapping?: Record<string, unknown>;
    features_snapshot?: Record<string, unknown>;
    rules?: Array<{
      rule_id?: string;
      passed?: boolean;
      status?: string;
      non_blocking?: boolean;
      message?: string;
      [key: string]: unknown;
    }>;
    rejected_rule?: Record<string, unknown> | null;
    [key: string]: unknown;
  };
  // Allow arbitrary additional fields
  [key: string]: unknown;
}

export interface SetupEvidenceFocusZone {
  id?: string | number;
  requested_zone_id?: string | number;
  type?: string;
  label?: string;
  price?: number;
  high?: number;
  low?: number;
  study?: string;
  source?: string;
}

export interface SetupEvidenceFocusImage {
  path?: string | null;
  region?: string | null;
  url?: string | null;
}

export interface SetupEvidenceSnapshot {
  zone_count?: number;
  label_count?: number;
  top_labels?: string[];
}

export interface SetupEvidence {
  status?: 'ok' | 'degraded' | 'missing';
  focus_zone?: SetupEvidenceFocusZone | null;
  focus_image?: SetupEvidenceFocusImage | null;
  pine_snapshot?: SetupEvidenceSnapshot | null;
  reason?: string;
}

// Main Trading Signal Interface - matches `trading_signals` table
export interface TradingSignal {
  id: string;
  created_at: string;
  updated_at?: string;

  // Asset identification
  symbol: string; // e.g., "BTCUSD", "XAUUSD"
  ticker?: string; // Legacy alias for symbol
  strategy_id?: string | null;
  strategy_version?: string | null;
  strategy_name?: string | null;

  // Direction
  side: SignalSide; // "buy" or "sell"
  action?: SignalSide; // Legacy alias for side (backwards-compatible)

  // High-level intent & execution hints (Sprint 6.2)
  /**
   * Normalized webhook / DB action: entry|exit|close_all|modify|cancel.
   * Stored in trading_signals.signal_action (see migrations/037_signal_actions.sql).
   */
  signal_action?: SignalActionType | string | null;
  /**
   * Order type hint from webhook: market|limit|stop.
   */
  order_type?: 'market' | 'limit' | 'stop' | string | null;
  /**
   * Optional trailing stop configuration emitted by strategy.
   * May be a simple flag, distance in pips, or structured JSON (frontend treats as opaque metadata).
   */
  trailing_stop?: unknown;
  /**
   * Optional additional TP levels (prices) provided by strategy.
   */
  multi_tp?: number[] | null;
  /**
   * Optional partial close percentage requested by strategy (0-100).
   */
  partial_close_percent?: number | null;

  // Entry parameters
  price?: number; // Entry price
  entry?: number; // Alternative entry field
  stop_loss?: number;
  sl?: number; // Alternative SL field
  take_profit?: number;
  tp?: number; // Alternative TP field
  size?: number; // DB/native position size field
  position_size?: number;
  image_url?: string | null;
  setup_evidence?: SetupEvidence | null;
  setup_score?: number | null;
  setup_grade?: string | null;
  setup_score_version?: string | null;
  setup_asset_class?: string | null;
  setup_sl_band?: string | null;
  setup_score_breakdown?: Record<string, unknown> | null;
  setup_tags?: string[] | null;
  setup_strengths?: string[] | null;
  setup_weaknesses?: string[] | null;

  // AI Analysis
  score?: number; // AI confidence 0-100
  ai_confidence?: number; // Legacy alias for score
  notes?: string | null; // AI reasoning text
  ai_reasoning?: AIReasoning | string | null; // Structured or stringified JSON
  filter_reason?: string | null; // Why signal was filtered/rejected

  // Status & Outcome
  status: SignalStatus;
  mode?: TradingMode;
  /** DB column run_mode (LIVE/PAPER); use with mode for stats. */
  run_mode?: string;

  // Zone / signal context (top-level DB columns from TradingView webhook)
  zone_id?: number;
  zone_type?: 'demand' | 'supply' | string;
  zone_grade?: string;
  entry_model?: string;
  liq_swept?: boolean;
  target_swept?: boolean;
  caused_sweep?: boolean;
  is_accuracy?: boolean;
  session?: number;
  trend?: number;
  htf_trend?: number;
  rsi?: number;
  rvol?: number;
  adx?: number;
  atr_ratio?: number;
  base_quality?: number;
  departure_strength?: number;
  liquidity_distance?: number;
  liquidity_spread?: number;
  liquidity_distance_pips?: number;
  liquidity_spread_pips?: number;
  return_strength?: number;

  // Trade metrics
  rr_ratio?: number;
  sl_pips?: number;
  risk_usd?: number | null;
  target_risk_usd?: number | null;
  effective_risk_percent?: number | null;
  spread_pips?: number | null;
  effective_sl_pips?: number | null;
  pip_value_per_lot?: number | null;
  pnl?: number;
  pnl_usd?: number; // Alternative PnL field (net: includes commission + swap)
  pnl_percentage?: number;
  commission?: number; // Broker commission (negative value, e.g. -17.05)
  swap?: number;       // Overnight swap (usually 0 for intraday)

  // Broker execution info (LIVE)
  broker_order_id?: string;
  close_broker_order_id?: string;
  /** Broker account name at execution (MetaApi or config). */
  account_name?: string | null;
  /** FK to broker_profiles.id — used to derive account_name when not set directly. */
  broker_profile_id?: number | null;

  // Exit information
  closed_at?: string;
  exit_price?: number;
  exit_type?: 'TP_HIT' | 'SL_HIT' | 'MANUAL' | 'TIME_STOP' | string;

  // New execution source and timestamps
  execution_source?: 'metaapi' | 'paper' | 'signal_only';
  broker_position_id?: string;
  opened_at?: string;
  last_broker_sync_at?: string;
}

export interface SignalStats {
  total_signals_24h: number;
  executed_count: number;
  filtered_count: number;
  failed_count: number;
  win_rate: number; // Backwards-compatible overall win rate (defaults to live)
  live_win_rate?: number; // Live-only win rate
  /** Number of closed trades that contribute to win_rate calculation */
  closed_trade_count?: number;
  ai_reject_rate: number;
  active_trades: number;
  total_pnl_24h: number; // Backwards-compatible PnL (defaults to live)
  live_pnl_24h?: number;
  paper_pnl_24h?: number;
  /** PnL for today only (resets at midnight UTC) - mixed LIVE+PAPER for backward compat */
  daily_pnl: number;
  /** LIVE-only PnL for today (resets at midnight UTC) */
  live_daily_pnl?: number;
  /** PAPER-only PnL for today (resets at midnight UTC) */
  paper_daily_pnl?: number;
  /** All-time cumulative PnL - mixed LIVE+PAPER for backward compat */
  total_pnl: number;
  /** All-time LIVE-only PnL */
  live_total_pnl?: number;
  /** All-time PAPER-only PnL */
  paper_total_pnl?: number;
  /** Daily drawdown % (today's loss relative to starting equity) */
  daily_drawdown_pct: number;
  /** Data source for PnL values: broker snapshot (most accurate) or signal records (fallback) */
  pnl_source?: 'broker_snapshot' | 'signal_records';
}

// Filter types for queries
export interface SignalFilter {
  mode?: TradingMode;
  status?: SignalStatus;
  symbol?: string;
  side?: SignalSide;
  from_date?: string;
  to_date?: string;
  limit?: number;
}

// Real-time event types
export type RealtimeEventType = 'INSERT' | 'UPDATE' | 'DELETE';

export interface RealtimePayload<T> {
  eventType: RealtimeEventType;
  new: T;
  old: T | null;
}

// Helper type guards and normalizers
export function normalizeSignal(
  raw: Partial<TradingSignal> & { run_mode?: string },
): TradingSignal {
  // IMPORTANT: Prioritize run_mode over mode since backend uses run_mode as the canonical field
  const rawMode = (raw as { run_mode?: string }).run_mode ?? raw.mode;
  const rawStatus = raw.status || 'pending';

  // Normalize high-level action when present, but keep unknown values for debugging.
  const rawSignalAction = (raw as { signal_action?: string }).signal_action;
  const normalizedSignalAction =
    typeof rawSignalAction === 'string'
      ? (rawSignalAction.toLowerCase() as SignalActionType | string)
      : rawSignalAction ?? undefined;

  const normalizedAccountName =
    typeof raw.account_name === 'string' ? raw.account_name.trim() : raw.account_name ?? null;
  return {
    id: raw.id || '',
    created_at: raw.created_at || new Date().toISOString(),
    updated_at: raw.updated_at,
    symbol: raw.symbol || raw.ticker || 'UNKNOWN',
    ticker: raw.ticker || raw.symbol,
    side: raw.side || raw.action || 'buy',
    action: raw.action || raw.side,
    price: raw.price ?? raw.entry,
    entry: raw.entry ?? raw.price,
    stop_loss: raw.stop_loss ?? raw.sl,
    sl: raw.sl ?? raw.stop_loss,
    take_profit: raw.take_profit ?? raw.tp,
    tp: raw.tp ?? raw.take_profit,
    size: raw.size,
    position_size: raw.position_size ?? raw.size,
    image_url: raw.image_url ?? null,
    setup_evidence: raw.setup_evidence ?? null,
    score: raw.score ?? raw.ai_confidence,
    ai_confidence: raw.ai_confidence ?? raw.score,
    notes: raw.notes,
    ai_reasoning: raw.ai_reasoning,
    filter_reason: raw.filter_reason,
    status: (typeof rawStatus === 'string'
      ? rawStatus.toLowerCase()
      : 'pending') as SignalStatus,
    mode: (typeof rawMode === 'string' ? rawMode.toUpperCase() : rawMode) as
      | TradingMode
      | undefined,
    run_mode: (raw as { run_mode?: string }).run_mode,
    zone_id: raw.zone_id,
    zone_type: raw.zone_type,
    zone_grade: raw.zone_grade,
    entry_model: raw.entry_model,
    liq_swept: raw.liq_swept,
    target_swept: raw.target_swept,
    caused_sweep: raw.caused_sweep,
    is_accuracy: raw.is_accuracy,
    session: raw.session,
    trend: raw.trend,
    htf_trend: raw.htf_trend,
    rsi: raw.rsi,
    rvol: raw.rvol,
    adx: raw.adx,
    atr_ratio: raw.atr_ratio,
    base_quality: raw.base_quality,
    departure_strength: raw.departure_strength,
    liquidity_distance: raw.liquidity_distance,
    liquidity_spread: raw.liquidity_spread,
    liquidity_distance_pips: raw.liquidity_distance_pips,
    liquidity_spread_pips: raw.liquidity_spread_pips,
    return_strength: raw.return_strength,
    rr_ratio: raw.rr_ratio,
    sl_pips: raw.sl_pips,
    risk_usd: raw.risk_usd ?? null,
    target_risk_usd: raw.target_risk_usd ?? null,
    effective_risk_percent: raw.effective_risk_percent ?? null,
    spread_pips: raw.spread_pips ?? null,
    effective_sl_pips: raw.effective_sl_pips ?? null,
    pip_value_per_lot: raw.pip_value_per_lot ?? null,
    pnl: raw.pnl ?? raw.pnl_usd,
    pnl_usd: raw.pnl_usd ?? raw.pnl,
    pnl_percentage: raw.pnl_percentage,
    commission: raw.commission ?? undefined,
    swap: raw.swap ?? undefined,
    broker_order_id: raw.broker_order_id,
    close_broker_order_id: raw.close_broker_order_id,
    account_name: normalizedAccountName,
    closed_at: raw.closed_at,
    opened_at: raw.opened_at,
    exit_price: raw.exit_price,
    exit_type: raw.exit_type,
    signal_action: normalizedSignalAction,
    order_type: raw.order_type,
    trailing_stop: raw.trailing_stop,
    multi_tp: (raw.multi_tp as number[] | null) ?? null,
    partial_close_percent: raw.partial_close_percent ?? null,
  };
}

// Get the display ticker (symbol) from a signal
export function getSymbol(signal: Partial<TradingSignal>): string {
  return signal.symbol || signal.ticker || 'UNKNOWN';
}

// Get the direction (buy/sell) from a signal
export function getSide(signal: Partial<TradingSignal>): 'buy' | 'sell' {
  const side = signal.side || signal.action || 'buy';
  return side.toLowerCase() as 'buy' | 'sell';
}

// Get the AI confidence score from a signal
export function getScore(signal: Partial<TradingSignal>): number | null {
  return signal.score ?? signal.ai_confidence ?? null;
}

// Get the gross PnL from a signal (price movement only, matching MetaTrader "Profit" column).
// The stored pnl/pnl_usd fields are NET (include commission + swap).
// Gross = net - commission - swap.
export function getPnl(signal: Partial<TradingSignal>): number | null {
  const net = signal.pnl ?? signal.pnl_usd ?? null;
  if (net === null) return null;
  const commission = signal.commission ?? 0;
  const swap = signal.swap ?? 0;
  return net - commission - swap;
}

// Get AI reasoning text from a signal
export function getNotes(signal: Partial<TradingSignal>): string | null {
  if (signal.notes) return signal.notes;
  if (signal.filter_reason) return signal.filter_reason;
  if (typeof signal.ai_reasoning === 'string') return signal.ai_reasoning;
  return null;
}

export interface AccountSummaryItem {
  id: number
  name: string
  account_type: 'funded' | 'evaluation' | 'personal'
  run_mode: 'LIVE' | 'PAPER'
  connection_status: 'connected' | 'error' | 'unknown'
  pnl_today: number | null
  pnl_total: number | null
  positions_count: number | null
  win_rate: number | null
  trades_today: number | null
  trades_90d?: number | null
}

export interface DashboardSummary {
  total_pnl_today: number | null
  /** Legacy API field covering the trailing 90 days. */
  total_pnl_all_time: number | null
  total_win_rate: number | null
  total_active_positions: number | null
  total_trades_today: number | null
  /** Older summaries lack this count and cannot substantiate a 90-day result. */
  total_trades_90d?: number | null
  max_drawdown_pct: number
  accounts: AccountSummaryItem[]
}
