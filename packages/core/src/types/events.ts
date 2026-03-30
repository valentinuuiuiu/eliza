import type { HandlerCallback } from './components';
import type { Entity, Room, World } from './environment';
import type { Memory } from './memory';
import type { ModelTypeName } from './model';
import type { Metadata, UUID } from './primitives';
import type { IAgentRuntime } from './runtime';
import type { ChainOperationResult, SwapQuote, TransactionReceipt } from './chain';

/**
 * Standard event types across all platforms
 */
export enum EventType {
  // World events
  WORLD_JOINED = 'WORLD_JOINED',
  WORLD_CONNECTED = 'WORLD_CONNECTED',
  WORLD_LEFT = 'WORLD_LEFT',

  // Entity events
  ENTITY_JOINED = 'ENTITY_JOINED',
  ENTITY_LEFT = 'ENTITY_LEFT',
  ENTITY_UPDATED = 'ENTITY_UPDATED',

  // Room events
  ROOM_JOINED = 'ROOM_JOINED',
  ROOM_LEFT = 'ROOM_LEFT',

  // Message events
  MESSAGE_RECEIVED = 'MESSAGE_RECEIVED',
  MESSAGE_SENT = 'MESSAGE_SENT',
  MESSAGE_DELETED = 'MESSAGE_DELETED',

  // Channel events
  CHANNEL_CLEARED = 'CHANNEL_CLEARED',

  // Voice events
  VOICE_MESSAGE_RECEIVED = 'VOICE_MESSAGE_RECEIVED',
  VOICE_MESSAGE_SENT = 'VOICE_MESSAGE_SENT',

  // Interaction events
  REACTION_RECEIVED = 'REACTION_RECEIVED',
  POST_GENERATED = 'POST_GENERATED',
  INTERACTION_RECEIVED = 'INTERACTION_RECEIVED',

  // Run events
  RUN_STARTED = 'RUN_STARTED',
  RUN_ENDED = 'RUN_ENDED',
  RUN_TIMEOUT = 'RUN_TIMEOUT',

  // Action events
  ACTION_STARTED = 'ACTION_STARTED',
  ACTION_COMPLETED = 'ACTION_COMPLETED',

  // Evaluator events
  EVALUATOR_STARTED = 'EVALUATOR_STARTED',
  EVALUATOR_COMPLETED = 'EVALUATOR_COMPLETED',

  // Model events
  MODEL_USED = 'MODEL_USED',

  // ── Web3 / DeFi events ────────────────────────────────────────────────────
  /** Agent has submitted a transaction to the mempool / RPC */
  TRANSACTION_SUBMITTED = 'TRANSACTION_SUBMITTED',
  /** Transaction is confirmed on-chain (receipt available) */
  TRANSACTION_CONFIRMED = 'TRANSACTION_CONFIRMED',
  /** Transaction reverted or failed */
  TRANSACTION_FAILED = 'TRANSACTION_FAILED',
  /** Agent executed a token swap */
  SWAP_EXECUTED = 'SWAP_EXECUTED',
  /** Agent completed a native or token transfer */
  TRANSFER_EXECUTED = 'TRANSFER_EXECUTED',
  /** Agent added liquidity to a pool */
  LIQUIDITY_ADDED = 'LIQUIDITY_ADDED',
  /** Agent removed liquidity from a pool */
  LIQUIDITY_REMOVED = 'LIQUIDITY_REMOVED',
  /** Wallet balance changed (detected via polling or subscription) */
  BALANCE_CHANGED = 'BALANCE_CHANGED',
  /** Price alert threshold crossed for a tracked token */
  PRICE_ALERT = 'PRICE_ALERT',
  /** Risk evaluator flagged a transaction as high risk */
  RISK_FLAGGED = 'RISK_FLAGGED',
}

/**
 * Platform-specific event type prefix
 */
export enum PlatformPrefix {
  DISCORD = 'DISCORD',
  TELEGRAM = 'TELEGRAM',
  TWITTER = 'TWITTER',
}

/**
 * Base payload interface for all events
 */
export interface EventPayload {
  runtime: IAgentRuntime;
  source: string;
  onComplete?: () => void;
}

/**
 * Payload for world-related events
 */
export interface WorldPayload extends EventPayload {
  world: World;
  rooms: Room[];
  entities: Entity[];
}

/**
 * Payload for entity-related events
 */
export interface EntityPayload extends EventPayload {
  entityId: UUID;
  worldId?: UUID;
  roomId?: UUID;
  metadata?: {
    orginalId: string;
    username: string;
    displayName?: string;
    [key: string]: any;
  };
}

/**
 * Payload for reaction-related events
 */
export interface MessagePayload extends EventPayload {
  message: Memory;
  callback?: HandlerCallback;
  onComplete?: () => void;
}

/**
 * Payload for channel cleared events
 */
export interface ChannelClearedPayload extends EventPayload {
  roomId: UUID;
  channelId: string;
  memoryCount: number;
}

/**
 * Payload for events that are invoked without a message
 */
export interface InvokePayload extends EventPayload {
  worldId: UUID;
  userId: string;
  roomId: UUID;
  callback?: HandlerCallback;
  source: string;
}

/**
 * Run event payload type
 */
export interface RunEventPayload extends EventPayload {
  runId: UUID;
  messageId: UUID;
  roomId: UUID;
  entityId: UUID;
  startTime: number;
  status: 'started' | 'completed' | 'timeout';
  endTime?: number;
  duration?: number;
  error?: string;
}

/**
 * Action event payload type
 */
export interface ActionEventPayload extends EventPayload {
  actionId: UUID;
  actionName: string;
  startTime?: number;
  completed?: boolean;
  error?: Error;
}

/**
 * Evaluator event payload type
 */
export interface EvaluatorEventPayload extends EventPayload {
  evaluatorId: UUID;
  evaluatorName: string;
  startTime?: number;
  completed?: boolean;
  error?: Error;
}

/**
 * Model event payload type
 */
export interface ModelEventPayload extends EventPayload {
  provider: string;
  type: ModelTypeName;
  prompt: string;
  tokens?: {
    prompt: number;
    completion: number;
    total: number;
  };
}

export type MessageReceivedHandlerParams = {
  runtime: IAgentRuntime;
  message: Memory;
  callback: HandlerCallback;
  onComplete?: () => void;
};

// ─────────────────────────────────────────────────────────────────────────────
// Web3 / DeFi Event Payloads
// ─────────────────────────────────────────────────────────────────────────────

/** Base payload for any on-chain transaction event */
export interface TransactionEventPayload extends EventPayload {
  chainId: string;
  txHash: string;
  result: ChainOperationResult;
  /** Human-readable description of what the transaction does */
  description?: string;
  /** Agent's wallet address that signed the transaction */
  signerAddress?: string;
}

/** Payload for SWAP_EXECUTED events */
export interface SwapEventPayload extends TransactionEventPayload {
  quote: SwapQuote;
  /** Actual output amount received (may differ from quote due to slippage) */
  actualOutputAmount?: string;
}

/** Payload for TRANSFER_EXECUTED events */
export interface TransferEventPayload extends TransactionEventPayload {
  /** Token address or 'native' */
  tokenAddress: string;
  tokenSymbol?: string;
  amount: string;
  fromAddress: string;
  toAddress: string;
}

/** Payload for LIQUIDITY_ADDED / LIQUIDITY_REMOVED events */
export interface LiquidityEventPayload extends TransactionEventPayload {
  dex: string;
  poolId: string;
  tokenASymbol?: string;
  tokenBSymbol?: string;
  tokenAAmount?: string;
  tokenBAmount?: string;
  lpTokensAmount?: string;
}

/** Payload for BALANCE_CHANGED events */
export interface BalanceChangedPayload extends EventPayload {
  chainId: string;
  walletAddress: string;
  tokenAddress: string;
  tokenSymbol?: string;
  previousBalance: string;
  newBalance: string;
  delta: string;
}

/** Payload for PRICE_ALERT events */
export interface PriceAlertPayload extends EventPayload {
  chainId: string;
  tokenAddress: string;
  tokenSymbol: string;
  currentPriceUsd: number;
  thresholdPriceUsd: number;
  direction: 'above' | 'below';
}

/** Payload for RISK_FLAGGED events */
export interface RiskFlaggedPayload extends EventPayload {
  chainId: string;
  txHash?: string;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  reasons: string[];
  /** The blocked action name, if transaction was halted */
  blockedAction?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Maps event types to their corresponding payload types
 */
export interface EventPayloadMap {
  [EventType.WORLD_JOINED]: WorldPayload;
  [EventType.WORLD_CONNECTED]: WorldPayload;
  [EventType.WORLD_LEFT]: WorldPayload;
  [EventType.ENTITY_JOINED]: EntityPayload;
  [EventType.ENTITY_LEFT]: EntityPayload;
  [EventType.ENTITY_UPDATED]: EntityPayload;
  [EventType.MESSAGE_RECEIVED]: MessagePayload;
  [EventType.MESSAGE_SENT]: MessagePayload;
  [EventType.MESSAGE_DELETED]: MessagePayload;
  [EventType.CHANNEL_CLEARED]: ChannelClearedPayload;
  [EventType.REACTION_RECEIVED]: MessagePayload;
  [EventType.POST_GENERATED]: InvokePayload;
  [EventType.INTERACTION_RECEIVED]: MessagePayload;
  [EventType.RUN_STARTED]: RunEventPayload;
  [EventType.RUN_ENDED]: RunEventPayload;
  [EventType.RUN_TIMEOUT]: RunEventPayload;
  [EventType.ACTION_STARTED]: ActionEventPayload;
  [EventType.ACTION_COMPLETED]: ActionEventPayload;
  [EventType.EVALUATOR_STARTED]: EvaluatorEventPayload;
  [EventType.EVALUATOR_COMPLETED]: EvaluatorEventPayload;
  [EventType.MODEL_USED]: ModelEventPayload;
  // Web3 / DeFi events
  [EventType.TRANSACTION_SUBMITTED]: TransactionEventPayload;
  [EventType.TRANSACTION_CONFIRMED]: TransactionEventPayload;
  [EventType.TRANSACTION_FAILED]: TransactionEventPayload;
  [EventType.SWAP_EXECUTED]: SwapEventPayload;
  [EventType.TRANSFER_EXECUTED]: TransferEventPayload;
  [EventType.LIQUIDITY_ADDED]: LiquidityEventPayload;
  [EventType.LIQUIDITY_REMOVED]: LiquidityEventPayload;
  [EventType.BALANCE_CHANGED]: BalanceChangedPayload;
  [EventType.PRICE_ALERT]: PriceAlertPayload;
  [EventType.RISK_FLAGGED]: RiskFlaggedPayload;
}

/**
 * Event handler function type
 */
export type EventHandler<T extends keyof EventPayloadMap> = (
  payload: EventPayloadMap[T]
) => Promise<void>;

/**
 * Defines a more specific type for event handlers, expecting an `Metadata`.
 * This aims to improve upon generic 'any' type handlers, providing a clearer contract
 * for functions that respond to events emitted within the agent runtime (see `emitEvent` in `AgentRuntime`).
 * Handlers can be synchronous or asynchronous.
 */
export type TypedEventHandler = (data: Metadata) => Promise<void> | void;
