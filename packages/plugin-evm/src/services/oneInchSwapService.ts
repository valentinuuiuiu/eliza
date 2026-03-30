/**
 * @file oneInchSwapService.ts
 * @description ISwapService implementation using the 1inch Aggregation Protocol v6.
 *
 * 1inch routes swaps through Uniswap v2/v3, Curve, Balancer, Sushi, and 500+ protocols
 * across all supported EVM chains, finding the optimal split-route for minimal price impact.
 *
 * API reference: https://portal.1inch.dev/documentation/swap/swagger
 *
 * Configuration (character.settings.secrets or env):
 *   ONEINCH_API_KEY   — 1inch Developer Portal API key (required for production)
 *                        Get one at: https://portal.1inch.dev
 *   EVM_SLIPPAGE_BPS  — default slippage in basis points (default: 100 = 1%)
 *
 * Note on 1inch API keys:
 *   The API is free for development but requires registration for production volumes.
 *   Without a key, requests may be rate-limited. The service gracefully falls back
 *   with appropriate error messages.
 */

import { encodeAbiParameters, parseAbiParameters, type Hex } from 'viem';
import {
  type SwapParams,
  type SwapQuote,
  type ChainTransaction,
  type ChainOperationResult,
  type IWalletService,
  ServiceType,
  ISwapService,
  EventType,
} from '@elizaos/core';
import type { IAgentRuntime } from '@elizaos/core';
import { getEvmChainConfig, NATIVE_TOKEN_ADDRESS } from '../config/chains';

const ONEINCH_BASE_URL = 'https://api.1inch.dev/swap/v6.0';

interface OneInchQuoteResponse {
  srcToken: { address: string; symbol: string; decimals: number };
  dstToken: { address: string; symbol: string; decimals: number };
  srcAmount: string;
  dstAmount: string;
  protocols: unknown[][];
  gas: number;
}

interface OneInchSwapResponse {
  srcToken: { address: string; symbol: string; decimals: number };
  dstToken: { address: string; symbol: string; decimals: number };
  srcAmount: string;
  dstAmount: string;
  protocols: unknown[][];
  tx: {
    from: string;
    to: string;
    data: string;
    value: string;
    gas: number;
    gasPrice: string;
  };
}

export class OneInchSwapService extends ISwapService {
  static override readonly serviceType = ServiceType.SWAP;

  private apiKey: string = '';
  private defaultSlippageBps: number = 100;

  public readonly capabilityDescription =
    'Executes token swaps on EVM chains via 1inch Aggregation Protocol v6 — routes through 500+ DEX protocols.';

  static async start(runtime: IAgentRuntime): Promise<OneInchSwapService> {
    const svc = new OneInchSwapService(runtime);
    svc.apiKey =
      runtime.getSetting('ONEINCH_API_KEY') ??
      process.env.ONEINCH_API_KEY ??
      '';
    svc.defaultSlippageBps = parseInt(
      runtime.getSetting('EVM_SLIPPAGE_BPS') ??
      process.env.EVM_SLIPPAGE_BPS ??
      '100',
      10
    );
    return svc;
  }

  /** Returns a configured chainId based on the current wallet service chain */
  getChainId(): string {
    // This service is instantiated per-chain by EvmWalletService
    return this.runtime.getSetting('EVM_CHAIN_ID') ?? process.env.EVM_CHAIN_ID ?? 'evm:1';
  }

  getAggregatorName(): string {
    return '1inch';
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) headers['Authorization'] = `Bearer ${this.apiKey}`;
    return headers;
  }

  /** Resolves 'native' to 1inch's native token address representation */
  private resolveAddress(address: string): string {
    return address === 'native' ? NATIVE_TOKEN_ADDRESS : address;
  }

  /** Converts our ElizaOS chainId to 1inch numeric chain ID */
  private getNumericChainId(chainId: string): number {
    const cfg = getEvmChainConfig(chainId);
    return cfg.evmChainId;
  }

  async getQuote(params: SwapParams): Promise<SwapQuote> {
    const chainId = params.chainId as string;
    const numericChainId = this.getNumericChainId(chainId);
    const slippageBps = params.slippageBps ?? this.defaultSlippageBps;
    const slippagePercent = slippageBps / 100;

    const src = this.resolveAddress(params.inputToken);
    const dst = this.resolveAddress(params.outputToken);

    // ── Step 1: Get quote (price + route, no tx serialisation) ──────────────
    const quoteUrl =
      `${ONEINCH_BASE_URL}/${numericChainId}/quote` +
      `?src=${src}&dst=${dst}&amount=${params.inputAmount}`;

    const quoteRes = await fetch(quoteUrl, { headers: this.getHeaders() });
    if (!quoteRes.ok) {
      const txt = await quoteRes.text();
      throw new Error(`1inch quote failed (${quoteRes.status}): ${txt}`);
    }
    const quoteData = (await quoteRes.json()) as OneInchQuoteResponse;

    // ── Step 2: Get swap transaction (requires user address) ────────────────
    if (!params.userAddress) {
      throw new Error('[OneInchSwapService] userAddress is required to build a 1inch swap transaction.');
    }

    const swapUrl =
      `${ONEINCH_BASE_URL}/${numericChainId}/swap` +
      `?src=${src}&dst=${dst}&amount=${params.inputAmount}` +
      `&from=${params.userAddress}` +
      `&slippage=${slippagePercent}` +
      `&disableEstimate=false`;

    const swapRes = await fetch(swapUrl, { headers: this.getHeaders() });
    if (!swapRes.ok) {
      const txt = await swapRes.text();
      throw new Error(`1inch swap build failed (${swapRes.status}): ${txt}`);
    }
    const swapData = (await swapRes.json()) as OneInchSwapResponse;

    // Encode the raw EVM transaction as hex for ChainTransaction.data
    // The 1inch tx object contains: to, data, value, gas, gasPrice
    const rawTxData = JSON.stringify(swapData.tx);

    const rawTx: ChainTransaction = {
      chainId,
      data: Buffer.from(rawTxData).toString('base64'),
      description: `1inch swap: ${params.inputAmount} ${params.inputToken} → ${params.outputToken}`,
      estimatedFee: `${(swapData.tx.gas * parseInt(swapData.tx.gasPrice, 10)) / 1e18}`,
    };

    // Calculate minimum output with slippage
    const outputAmount = BigInt(quoteData.dstAmount);
    const minOutput = (outputAmount * BigInt(10000 - slippageBps)) / BigInt(10000);

    return {
      quoteId: `1inch-${numericChainId}-${Date.now()}`,
      chainId,
      inputToken: quoteData.srcToken,
      outputToken: quoteData.dstToken,
      inputAmount: params.inputAmount,
      expectedOutputAmount: quoteData.dstAmount,
      minimumOutputAmount: minOutput.toString(),
      priceImpactPercent: 0, // 1inch v6 quote doesn't expose price impact directly
      estimatedFee: rawTx.estimatedFee ?? '0',
      aggregator: '1inch',
      rawTransaction: rawTx,
      expiresAt: Date.now() + 60_000, // 1inch transactions typically valid for 60s
    };
  }

  async executeSwap(quote: SwapQuote, wallet: IWalletService): Promise<ChainOperationResult> {
    if (Date.now() > quote.expiresAt) {
      throw new Error('[OneInchSwapService] Quote expired. Fetch a fresh quote before executing.');
    }

    // The rawTransaction.data is base64-encoded JSON of the 1inch tx object
    // EvmWalletService.signAndSend expects a signed serialised tx (hex)
    // We need to handle the 1inch tx differently — use walletClient directly
    const txJson = JSON.parse(Buffer.from(quote.rawTransaction.data, 'base64').toString('utf-8')) as {
      to: string;
      data: string;
      value: string;
      gas: number;
      gasPrice: string;
    };

    // Use the wallet's internal viem client for sending
    // We cast to access EVM-specific internals (plugin-internal contract)
    const evmWallet = wallet as unknown as {
      getWalletClient: () => import('viem').WalletClient;
      getEvmChainConfig: () => import('../config/chains').EvmChainConfig;
    };

    const walletClient = evmWallet.getWalletClient();
    const chainCfg = evmWallet.getEvmChainConfig();

    const txHash = await walletClient.sendTransaction({
      to: txJson.to as `0x${string}`,
      data: txJson.data as `0x${string}`,
      value: BigInt(txJson.value ?? '0'),
      gas: BigInt(txJson.gas),
      gasPrice: BigInt(txJson.gasPrice),
      chain: {
        id: chainCfg.evmChainId,
        name: chainCfg.name,
        nativeCurrency: chainCfg.nativeCurrency,
        rpcUrls: { default: { http: [chainCfg.rpcUrl ?? ''] } },
      },
    } as Parameters<typeof walletClient.sendTransaction>[0]);

    const result: ChainOperationResult = { success: true, txHash };

    await this.runtime.emitEvent(EventType.SWAP_EXECUTED, {
      runtime: this.runtime,
      source: 'plugin-evm',
      chainId: quote.chainId,
      txHash,
      result,
      quote,
    });

    return result;
  }

  async stop(): Promise<void> {
    // No persistent state
  }
}
