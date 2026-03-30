/**
 * @file chain.ts
 * @description Chain-agnostic abstractions for multi-chain Web3 infrastructure.
 *
 * This module defines the foundational types that allow ElizaOS agents to operate
 * across any blockchain ecosystem — Solana (SVM), EVM networks, Cosmos, Sui, etc. —
 * through a unified interface. Chain-specific plugins implement these abstractions.
 *
 * Architecture:
 *   IChainService   ← base: RPC connectivity, block info, gas estimation
 *   IWalletService  ← extends IChainService: key management, signing, balances
 *   ISwapService    ← extends Service: DEX/aggregator swap execution
 *
 * Diagram:
 *   ┌─────────────────────────────────────────────────────────┐
 *   │                    @elizaos/core                        │
 *   │  IChainService  ──►  IWalletService  ──►  ISwapService  │
 *   │  (RPC/blocks)       (keys/signing)       (DEX quotes)   │
 *   └──────────────────────┬──────────────────────────────────┘
 *                          │ implemented by
 *          ┌───────────────┼──────────────────┐
 *          ▼               ▼                  ▼
 *   plugin-solana    plugin-evm         plugin-cosmos
 *   (SVM/Jupiter)   (EVM/1inch)        (IBC/Osmosis)
 */

import { Service, ServiceType } from './service';
import type { TokenBalance, TokenData } from './token';

// ─────────────────────────────────────────────────────────────────────────────
// Chain Identity
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Canonical chain identifiers. Plugins register implementations for these IDs.
 * The string value matches common industry conventions (CAIP-2 inspired).
 */
export enum ChainId {
  // SVM
  SOLANA = 'solana:mainnet',
  SOLANA_DEVNET = 'solana:devnet',

  // EVM — each is a separate chain plugin instance
  ETHEREUM = 'evm:1',
  BASE = 'evm:8453',
  ARBITRUM = 'evm:42161',
  OPTIMISM = 'evm:10',
  POLYGON = 'evm:137',
  BSC = 'evm:56',
  AVALANCHE = 'evm:43114',

  // Cosmos / IBC
  COSMOS_HUB = 'cosmos:cosmoshub-4',
  OSMOSIS = 'cosmos:osmosis-1',

  // Move-based
  SUI = 'sui:mainnet',
  APTOS = 'aptos:mainnet',
}

/** Broad ecosystem family — used to route to the right SDK internals */
export type ChainFamily = 'svm' | 'evm' | 'cosmos' | 'move';

/** Metadata describing a chain's properties */
export interface ChainDescriptor {
  chainId: ChainId | string;
  family: ChainFamily;
  name: string;
  nativeCurrency: {
    symbol: string;
    decimals: number;
    address: string; // canonical "native" address, e.g. 'SOL', 'ETH', '0xEeeE...'
  };
  rpcUrl?: string;
  explorerUrl?: string;
  isTestnet?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Transaction Primitives
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Chain-agnostic transaction request. Each chain plugin serialises this
 * into the chain-native format before signing.
 */
export interface ChainTransaction {
  chainId: ChainId | string;
  /** Serialised transaction (base64 / hex / JSON — chain-specific) */
  data: string;
  /** Human-readable description for audit logs and agent memory */
  description?: string;
  /** Optional estimated gas / compute units */
  estimatedFee?: string;
}

/** Unified transaction receipt returned after on-chain confirmation */
export interface TransactionReceipt {
  chainId: ChainId | string;
  txHash: string;
  blockNumber?: number;
  blockTimestamp?: number;
  success: boolean;
  fee?: string;
  logs?: TransactionLog[];
  error?: string;
  explorerUrl?: string;
}

/** Parsed on-chain log / event */
export interface TransactionLog {
  address?: string;
  topics?: string[];
  data?: string;
  /** Decoded human-readable description */
  decoded?: string;
}

/** Result wrapper for any on-chain operation (mirrors lp.ts TransactionResult) */
export interface ChainOperationResult {
  success: boolean;
  txHash?: string;
  receipt?: TransactionReceipt;
  error?: string;
  /** Additional chain-specific data */
  data?: Record<string, unknown>;
}

// ─────────────────────────────────────────────────────────────────────────────
// IChainService — RPC connectivity layer
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Provides low-level RPC access to a single blockchain.
 * Plugins implement one IChainService per ChainId they support.
 */
export abstract class IChainService extends Service {
  static override readonly serviceType = ServiceType.CHAIN;

  public readonly capabilityDescription =
    'Provides RPC connectivity and block data for a specific blockchain.';

  /** Returns the chain descriptor for this service instance */
  abstract getChainDescriptor(): ChainDescriptor;

  /** Returns the latest confirmed block number / slot */
  abstract getBlockNumber(): Promise<number>;

  /**
   * Estimates network fee for a given transaction payload.
   * Returns fee denominated in the chain's native currency (human-readable).
   */
  abstract estimateFee(tx: ChainTransaction): Promise<string>;

  /**
   * Waits for a transaction to be confirmed on-chain.
   * @param txHash  The transaction hash to monitor.
   * @param timeoutMs  Maximum wait time in milliseconds (default: 60_000).
   */
  abstract waitForConfirmation(txHash: string, timeoutMs?: number): Promise<TransactionReceipt>;

  /** Returns raw JSON-RPC / RPC result for advanced use cases */
  abstract call<T = unknown>(method: string, params?: unknown[]): Promise<T>;
}

// ─────────────────────────────────────────────────────────────────────────────
// IWalletService — key management + signing (replaces old IWalletService)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Chain-agnostic wallet service. Handles key derivation, address resolution,
 * balance queries, and transaction signing/sending.
 *
 * Replaces the previous Solana-specific IWalletService (which had `transferSol`).
 * Chain-specific methods live in the concrete plugin implementations.
 *
 * Keys are sourced from `character.settings.secrets`:
 *   - SOLANA_PRIVATE_KEY   (base58 encoded)
 *   - EVM_PRIVATE_KEY      (0x-prefixed hex)
 *   - COSMOS_MNEMONIC      (BIP39 mnemonic)
 *   - SUI_PRIVATE_KEY      (base64 encoded)
 */
export abstract class IWalletService extends Service {
  static override readonly serviceType = ServiceType.WALLET;

  public readonly capabilityDescription =
    'Manages wallet keys, balances, and transaction signing for a specific blockchain.';

  /** Returns the chain this wallet service operates on */
  abstract getChainDescriptor(): ChainDescriptor;

  /**
   * Returns the public address/key for this wallet on the given chain.
   * @param index  Optional HD wallet index (default: 0)
   */
  abstract getAddress(index?: number): Promise<string>;

  /**
   * Retrieves all token balances in this wallet.
   * @param owner  Optional override address (to query third-party wallets read-only)
   */
  abstract getBalances(owner?: string): Promise<TokenBalance[]>;

  /** Returns the native currency balance (e.g., SOL, ETH) as a human-readable number */
  abstract getNativeBalance(owner?: string): Promise<number>;

  /**
   * Returns the balance of a specific token.
   * @param tokenAddress  Mint address / contract address / native symbol
   * @param owner  Optional override address
   */
  abstract getTokenBalance(tokenAddress: string, owner?: string): Promise<TokenBalance | null>;

  /**
   * Retrieves the complete portfolio valuation (balances + USD values).
   * @param owner  Optional override address
   */
  abstract getPortfolio(owner?: string): Promise<WalletPortfolio>;

  /**
   * Signs and broadcasts a chain transaction.
   * @param tx  Chain-agnostic transaction descriptor
   * @returns  Operation result including tx hash and receipt
   */
  abstract signAndSend(tx: ChainTransaction): Promise<ChainOperationResult>;

  /**
   * Transfers native currency (SOL, ETH, ATOM, etc.) to a recipient.
   * @param to      Recipient address
   * @param amount  Human-readable amount (e.g., "1.5" for 1.5 SOL)
   * @returns Operation result
   */
  abstract transferNative(to: string, amount: string): Promise<ChainOperationResult>;

  /**
   * Transfers an SPL/ERC-20/CW-20 token to a recipient.
   * @param tokenAddress  Token mint / contract address
   * @param to            Recipient address
   * @param amount        Human-readable amount
   * @returns Operation result
   */
  abstract transferToken(
    tokenAddress: string,
    to: string,
    amount: string
  ): Promise<ChainOperationResult>;
}

// ─────────────────────────────────────────────────────────────────────────────
// ISwapService — DEX / aggregator swap execution
// ─────────────────────────────────────────────────────────────────────────────

/** Input parameters for requesting a swap quote */
export interface SwapParams {
  chainId: ChainId | string;
  /** Input token address (use 'native' for the chain's native currency) */
  inputToken: string;
  /** Output token address (use 'native' for the chain's native currency) */
  outputToken: string;
  /** Human-readable input amount */
  inputAmount: string;
  /** Allowed slippage in basis points (e.g., 50 = 0.5%) */
  slippageBps?: number;
  /** Sender/signer address — required for route optimisation */
  userAddress?: string;
}

/** A DEX/aggregator swap quote, ready to be executed */
export interface SwapQuote {
  /** Unique quote identifier (may expire) */
  quoteId: string;
  chainId: ChainId | string;
  inputToken: TokenData | { address: string; symbol: string; decimals: number };
  outputToken: TokenData | { address: string; symbol: string; decimals: number };
  /** Human-readable input amount */
  inputAmount: string;
  /** Expected output amount (human-readable, after fees) */
  expectedOutputAmount: string;
  /** Minimum output amount at given slippage */
  minimumOutputAmount: string;
  /** Price impact in percent */
  priceImpactPercent: number;
  /** Estimated network fee in native currency */
  estimatedFee: string;
  /** Aggregator/DEX name (e.g., 'Jupiter', '1inch', 'Osmosis') */
  aggregator: string;
  /** Route hops for display */
  route?: SwapRouteHop[];
  /** Raw serialised transaction data — consumed by IWalletService.signAndSend */
  rawTransaction: ChainTransaction;
  /** Unix timestamp after which this quote expires */
  expiresAt: number;
}

/** A single hop in a multi-hop swap route */
export interface SwapRouteHop {
  dex: string;
  poolAddress: string;
  inputToken: string;
  outputToken: string;
  fee?: number;
}

/**
 * Provides swap quote generation and execution for a specific chain/aggregator.
 * Plugin implementations wrap Jupiter (Solana), 1inch (EVM), Osmosis (Cosmos), etc.
 */
export abstract class ISwapService extends Service {
  static override readonly serviceType = ServiceType.SWAP;

  public readonly capabilityDescription =
    'Provides token swap quotes and execution via DEX aggregators.';

  /** Returns the chain this swap service operates on */
  abstract getChainId(): ChainId | string;

  /** Returns the aggregator name (e.g., 'Jupiter', '1inch') */
  abstract getAggregatorName(): string;

  /**
   * Fetches the best swap route and quote for given parameters.
   * @throws  If no route found or aggregator unreachable
   */
  abstract getQuote(params: SwapParams): Promise<SwapQuote>;

  /**
   * Executes a previously fetched swap quote.
   * Internally calls wallet.signAndSend with the raw transaction from the quote.
   * @param quote   A SwapQuote returned by getQuote (must not be expired)
   * @param wallet  The wallet service that will sign the transaction
   */
  abstract executeSwap(quote: SwapQuote, wallet: IWalletService): Promise<ChainOperationResult>;

  /**
   * Convenience method: fetches a quote and immediately executes it.
   * The agent should call getQuote first and validate before auto-executing
   * in production to avoid expired quotes.
   */
  async quoteAndSwap(params: SwapParams, wallet: IWalletService): Promise<ChainOperationResult> {
    const quote = await this.getQuote(params);
    return this.executeSwap(quote, wallet);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Portfolio types
// ─────────────────────────────────────────────────────────────────────────────

/** A token holding with USD valuation */
export interface WalletAsset extends TokenBalance {
  chain: ChainId | string;
  priceUsd?: number;
  valueUsd?: number;
}

/** Aggregated multi-chain portfolio snapshot */
export interface WalletPortfolio {
  /** Total portfolio value across all chains in USD */
  totalValueUsd: number;
  /** Per-asset breakdown */
  assets: WalletAsset[];
  /** ISO-8601 timestamp of the snapshot */
  snapshotAt: string;
}

/** Multi-chain portfolio: keyed by ChainId */
export type MultiChainPortfolio = Record<string, WalletPortfolio>;
