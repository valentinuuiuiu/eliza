/**
 * @file swapTokens.ts
 * @description SWAP_TOKENS action — autonomous DEX aggregator swap execution.
 *
 * The agent:
 *   1. Extracts swap intent from the message (LLM-powered)
 *   2. Fetches the best route quote from the active ISwapService
 *   3. Validates: price impact, slippage, sufficient balance
 *   4. Executes the swap autonomously
 *   5. Emits SWAP_EXECUTED event for evaluators and memory
 *
 * Examples:
 *   "Swap 1 SOL for USDC"
 *   "Exchange 100 USDC to ETH with max 1% slippage"
 *   "Buy 500 USDT with my ETH"
 *   "Swap all my MATIC for USDC"
 */

import {
  type Action,
  type HandlerCallback,
  type IAgentRuntime,
  type Memory,
  type State,
  ModelType,
} from '@elizaos/core';
import { getWalletService, getSwapService, toRawAmount, fromRawAmount, formatUsd } from '../utils/chainUtils';

/** Maximum price impact before auto-aborting (safety guard for autonomous execution) */
const MAX_AUTO_PRICE_IMPACT_PERCENT = 5;

interface SwapIntent {
  inputToken: string;    // 'native' or token address / symbol
  outputToken: string;   // 'native' or token address / symbol
  inputAmount: string;   // human-readable decimal
  slippageBps?: number;  // basis points, e.g. 50 = 0.5%
}

const EXTRACT_PROMPT = `Extract swap intent from the user's message.
Return a JSON object with:
  - inputToken: the token being sold — address, symbol, or "native" for chain native currency (string)
  - outputToken: the token being bought — address, symbol, or "native" (string)
  - inputAmount: the amount to sell as a decimal string (string)
  - slippageBps: slippage tolerance in basis points (number, default: 50)

Examples:
  "Swap 1 SOL for USDC" → {"inputToken":"native","outputToken":"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v","inputAmount":"1","slippageBps":50}
  "Exchange 0.5 ETH for USDC with 1% slippage" → {"inputToken":"native","outputToken":"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","inputAmount":"0.5","slippageBps":100}

User message: "{{message}}"
Chain: {{chain}}

Known native symbol: {{nativeSymbol}}
Respond ONLY with a valid JSON object, no markdown.`;

export const swapTokensAction: Action = {
  name: 'SWAP_TOKENS',
  description:
    'Executes an autonomous token swap via the best DEX aggregator route (Jupiter on Solana, 1inch on EVM). Validates price impact before executing.',

  similes: [
    'SWAP',
    'EXCHANGE_TOKENS',
    'TOKEN_SWAP',
    'BUY_TOKEN',
    'SELL_TOKEN',
    'TRADE_TOKEN',
    'DEX_SWAP',
  ],

  examples: [
    [
      { user: 'user', content: { text: 'Swap 1 SOL for USDC' } },
      {
        user: 'agent',
        content: {
          text: 'Fetching the best swap route for 1 SOL → USDC...',
          action: 'SWAP_TOKENS',
        },
      },
    ],
    [
      { user: 'user', content: { text: 'Exchange 100 USDC to ETH' } },
      {
        user: 'agent',
        content: {
          text: 'Getting quote for 100 USDC → ETH via 1inch...',
          action: 'SWAP_TOKENS',
        },
      },
    ],
  ],

  validate: async (runtime: IAgentRuntime, _message: Memory): Promise<boolean> => {
    try {
      getWalletService(runtime);
      getSwapService(runtime);
      return true;
    } catch {
      return false;
    }
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State,
    _options: Record<string, unknown>,
    callback: HandlerCallback
  ): Promise<void> => {
    try {
      const wallet = getWalletService(runtime);
      const swapSvc = getSwapService(runtime);
      const chain = wallet.getChainDescriptor();
      const userAddress = await wallet.getAddress();

      // ── Extract intent ────────────────────────────────────────────────────
      const prompt = EXTRACT_PROMPT
        .replace('{{message}}', message.content.text ?? '')
        .replace('{{chain}}', chain.name)
        .replace('{{nativeSymbol}}', chain.nativeCurrency.symbol);

      const raw = await runtime.useModel(ModelType.TEXT_SMALL, { prompt });

      let intent: SwapIntent;
      try {
        const cleaned = (raw as string).replace(/```json|```/g, '').trim();
        intent = JSON.parse(cleaned) as SwapIntent;
      } catch {
        await callback({
          text: 'Could not parse swap details from your message. Please specify: amount, input token, and output token.',
          thought: 'Failed to extract swap parameters.',
        });
        return;
      }

      // ── Validation ────────────────────────────────────────────────────────
      if (!intent.inputToken || !intent.outputToken || !intent.inputAmount) {
        await callback({
          text: 'Please specify the input token, output token, and amount to swap.',
          thought: 'Missing required swap parameters.',
        });
        return;
      }

      const amount = parseFloat(intent.inputAmount);
      if (isNaN(amount) || amount <= 0) {
        await callback({
          text: `Invalid swap amount: "${intent.inputAmount}".`,
          thought: 'Invalid amount in swap intent.',
        });
        return;
      }

      // ── Balance check ─────────────────────────────────────────────────────
      const isNativeInput = intent.inputToken === 'native' ||
        intent.inputToken.toUpperCase() === chain.nativeCurrency.symbol.toUpperCase();

      if (isNativeInput) {
        const bal = await wallet.getNativeBalance();
        if (bal < amount) {
          await callback({
            text: `Insufficient ${chain.nativeCurrency.symbol}. Available: ${bal.toFixed(6)}, Required: ${intent.inputAmount}`,
            thought: 'Insufficient native balance for swap.',
          });
          return;
        }
      } else {
        const tokenBal = await wallet.getTokenBalance(intent.inputToken);
        const available = tokenBal?.uiAmount ?? 0;
        if (available < amount) {
          await callback({
            text: `Insufficient token balance. Available: ${available}, Required: ${intent.inputAmount}`,
            thought: 'Insufficient token balance for swap.',
          });
          return;
        }
      }

      // ── Get quote ─────────────────────────────────────────────────────────
      // Convert to raw units for aggregator APIs
      const decimals = chain.nativeCurrency.decimals;
      const rawInputAmount = toRawAmount(intent.inputAmount, decimals);

      await callback({
        text: `Fetching best route from ${swapSvc.getAggregatorName()}...`,
        thought: `Getting swap quote: ${intent.inputAmount} ${intent.inputToken} → ${intent.outputToken}`,
      });

      const quote = await swapSvc.getQuote({
        chainId: chain.chainId,
        inputToken: isNativeInput ? 'native' : intent.inputToken,
        outputToken: intent.outputToken === chain.nativeCurrency.symbol ? 'native' : intent.outputToken,
        inputAmount: rawInputAmount,
        slippageBps: intent.slippageBps ?? 50,
        userAddress,
      });

      // ── Price impact safety check ─────────────────────────────────────────
      if (quote.priceImpactPercent > MAX_AUTO_PRICE_IMPACT_PERCENT) {
        await callback({
          text: [
            `⚠️ **High price impact detected!**`,
            `Price impact: **${quote.priceImpactPercent.toFixed(2)}%** (threshold: ${MAX_AUTO_PRICE_IMPACT_PERCENT}%)`,
            `Swap aborted to protect funds.`,
            `Use a smaller amount or wait for better liquidity.`,
          ].join('\n'),
          thought: `Swap aborted: price impact ${quote.priceImpactPercent.toFixed(2)}% exceeds ${MAX_AUTO_PRICE_IMPACT_PERCENT}% threshold.`,
        });
        return;
      }

      // ── Present quote and execute ─────────────────────────────────────────
      const expectedOutput = fromRawAmount(quote.expectedOutputAmount, decimals);
      const minOutput = fromRawAmount(quote.minimumOutputAmount, decimals);

      await callback({
        text: [
          `📊 **Swap Quote (${swapSvc.getAggregatorName()})**`,
          `- Route: ${quote.route?.map((h) => h.dex).join(' → ') ?? 'direct'}`,
          `- Input: **${intent.inputAmount} ${intent.inputToken}**`,
          `- Expected output: **${expectedOutput}**`,
          `- Minimum output (${(intent.slippageBps ?? 50) / 100}% slippage): ${minOutput}`,
          `- Price impact: ${quote.priceImpactPercent.toFixed(3)}%`,
          `- Estimated fee: ${quote.estimatedFee}`,
          ``,
          `Executing swap...`,
        ].join('\n'),
        thought: `Quote received. Executing swap: ${intent.inputAmount} → expected ${expectedOutput}.`,
      });

      const result = await swapSvc.executeSwap(quote, wallet);

      if (result.success) {
        await callback({
          text: [
            `✅ **Swap executed!**`,
            `- TX: \`${result.txHash}\``,
            result.receipt?.explorerUrl ? `- 🔍 [View on explorer](${result.receipt.explorerUrl})` : '',
          ].filter(Boolean).join('\n'),
          thought: `Swap succeeded. TX: ${result.txHash}`,
        });
      } else {
        await callback({
          text: `❌ Swap failed: ${result.error}`,
          thought: `Swap failed: ${result.error}`,
        });
      }
    } catch (err) {
      await callback({
        text: `Swap error: ${err instanceof Error ? err.message : String(err)}`,
        thought: 'Unhandled error during swap.',
      });
    }
  },
};
