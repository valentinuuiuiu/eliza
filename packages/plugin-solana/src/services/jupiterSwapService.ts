/**
 * @file jupiterSwapService.ts
 * @description ISwapService implementation using the Jupiter Aggregator on Solana.
 *
 * Jupiter is the leading DEX aggregator on Solana, routing through Orca, Raydium,
 * Meteora, Phoenix, and 30+ other AMMs to find optimal swap routes.
 *
 * API: https://station.jup.ag/docs/apis/swap-api
 *
 * Configuration (character.settings.secrets or env):
 *   JUPITER_API_URL      — optional custom endpoint (default: https://quote-api.jup.ag/v6)
 *   SOLANA_SLIPPAGE_BPS  — default slippage in basis points (default: 50 = 0.5%)
 *
 * Flow:
 *   1. getQuote()  → GET /quote  → returns best route + serialised transaction
 *   2. executeSwap() → wallet.signAndSend(quote.rawTransaction)
 */

import {
  type SwapParams,
  type SwapQuote,
  type ChainOperationResult,
  type IWalletService,
  type ChainTransaction,
  ChainId,
  ServiceType,
  ISwapService,
  EventType,
} from '@elizaos/core';
import type { IAgentRuntime } from '@elizaos/core';

const JUPITER_QUOTE_API = 'https://quote-api.jup.ag/v6';
/** Native SOL mint address used by Jupiter */
const SOL_MINT = 'So11111111111111111111111111111111111111112';

interface JupiterQuoteResponse {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: string;
  slippageBps: number;
  platformFee?: unknown;
  priceImpactPct: string;
  routePlan: JupiterRoutePlanItem[];
  contextSlot?: number;
  timeTaken?: number;
}

interface JupiterRoutePlanItem {
  swapInfo: {
    ammKey: string;
    label?: string;
    inputMint: string;
    outputMint: string;
    inAmount: string;
    outAmount: string;
    feeAmount: string;
    feeMint: string;
  };
  percent: number;
}

interface JupiterSwapResponse {
  swapTransaction: string; // base64-encoded versioned transaction
  lastValidBlockHeight: number;
  prioritizationFeeLamports?: number;
}

export class JupiterSwapService extends ISwapService {
  static override readonly serviceType = ServiceType.SWAP;

  private apiUrl: string = JUPITER_QUOTE_API;
  private defaultSlippageBps: number = 50;

  public readonly capabilityDescription =
    'Executes token swaps on Solana via Jupiter Aggregator — finds the best route across 30+ DEXs.';

  static async start(runtime: IAgentRuntime): Promise<JupiterSwapService> {
    const svc = new JupiterSwapService(runtime);
    svc.apiUrl =
      runtime.getSetting('JUPITER_API_URL') ??
      process.env.JUPITER_API_URL ??
      JUPITER_QUOTE_API;
    svc.defaultSlippageBps = parseInt(
      runtime.getSetting('SOLANA_SLIPPAGE_BPS') ??
      process.env.SOLANA_SLIPPAGE_BPS ??
      '50',
      10
    );
    return svc;
  }

  getChainId(): string {
    return ChainId.SOLANA;
  }

  getAggregatorName(): string {
    return 'Jupiter';
  }

  /** Resolves 'native' token alias to the wrapped SOL mint */
  private resolveMint(address: string): string {
    return address === 'native' ? SOL_MINT : address;
  }

  async getQuote(params: SwapParams): Promise<SwapQuote> {
    const inputMint = this.resolveMint(params.inputToken);
    const outputMint = this.resolveMint(params.outputToken);
    const slippageBps = params.slippageBps ?? this.defaultSlippageBps;

    // Jupiter expects raw integer amounts — we need decimals to convert
    // For now we accept inputAmount as raw lamports string for SOL, or
    // pass through if the caller already provides raw units.
    // Plugin-defi actions are responsible for decimal conversion.
    const inAmount = params.inputAmount;

    const quoteUrl =
      `${this.apiUrl}/quote` +
      `?inputMint=${inputMint}` +
      `&outputMint=${outputMint}` +
      `&amount=${inAmount}` +
      `&slippageBps=${slippageBps}` +
      `&swapMode=ExactIn` +
      (params.userAddress ? `&userPublicKey=${params.userAddress}` : '');

    const quoteRes = await fetch(quoteUrl);
    if (!quoteRes.ok) {
      const errorText = await quoteRes.text();
      throw new Error(`Jupiter quote failed (${quoteRes.status}): ${errorText}`);
    }
    const quoteData = (await quoteRes.json()) as JupiterQuoteResponse;

    // ── Fetch serialised swap transaction ──────────────────────────────────
    const swapBody: Record<string, unknown> = {
      quoteResponse: quoteData,
      userPublicKey: params.userAddress ?? '',
      wrapAndUnwrapSol: true,
      computeUnitPriceMicroLamports: 'auto',
    };

    const swapRes = await fetch(`${this.apiUrl}/swap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(swapBody),
    });

    if (!swapRes.ok) {
      const errorText = await swapRes.text();
      throw new Error(`Jupiter swap serialisation failed (${swapRes.status}): ${errorText}`);
    }
    const swapData = (await swapRes.json()) as JupiterSwapResponse;

    const rawTx: ChainTransaction = {
      chainId: ChainId.SOLANA,
      data: swapData.swapTransaction,
      description: `Jupiter swap: ${params.inputAmount} ${params.inputToken} → ${params.outputToken}`,
    };

    const route = quoteData.routePlan.map((hop) => ({
      dex: hop.swapInfo.label ?? hop.swapInfo.ammKey,
      poolAddress: hop.swapInfo.ammKey,
      inputToken: hop.swapInfo.inputMint,
      outputToken: hop.swapInfo.outputMint,
      fee: Number(hop.swapInfo.feeAmount),
    }));

    const priceImpact = parseFloat(quoteData.priceImpactPct) * 100;

    return {
      quoteId: `jup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      chainId: ChainId.SOLANA,
      inputToken: {
        address: inputMint,
        symbol: params.inputToken === 'native' ? 'SOL' : params.inputToken,
        decimals: 9,
      },
      outputToken: {
        address: outputMint,
        symbol: params.outputToken === 'native' ? 'SOL' : params.outputToken,
        decimals: 9,
      },
      inputAmount: params.inputAmount,
      expectedOutputAmount: quoteData.outAmount,
      minimumOutputAmount: quoteData.otherAmountThreshold,
      priceImpactPercent: priceImpact,
      estimatedFee: '0.000005', // ~5000 lamports base fee
      aggregator: 'Jupiter',
      route,
      rawTransaction: rawTx,
      expiresAt: Date.now() + 30_000, // Jupiter quotes expire in ~30s
    };
  }

  async executeSwap(quote: SwapQuote, wallet: IWalletService): Promise<ChainOperationResult> {
    if (Date.now() > quote.expiresAt) {
      throw new Error(
        '[JupiterSwapService] Quote expired. Fetch a fresh quote before executing.'
      );
    }

    const result = await wallet.signAndSend(quote.rawTransaction);

    if (result.success) {
      await this.runtime.emitEvent(EventType.SWAP_EXECUTED, {
        runtime: this.runtime,
        source: 'plugin-solana',
        chainId: ChainId.SOLANA,
        txHash: result.txHash ?? '',
        result,
        quote,
      });
    }

    return result;
  }

  async stop(): Promise<void> {
    // No persistent connections to close
  }
}
