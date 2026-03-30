/**
 * @file getTokenPrice.ts
 * @description GET_TOKEN_PRICE action — fetches real-time token price and market data.
 *
 * Sources prices from:
 *   - Solana: Jupiter Price API v2
 *   - EVM: CoinGecko public API + 1inch price API
 *
 * Examples:
 *   "What is the price of SOL?"
 *   "How much is ETH worth right now?"
 *   "Get the price of BONK on Solana"
 *   "Show me BTC price"
 */

import {
  type Action,
  type HandlerCallback,
  type IAgentRuntime,
  type Memory,
  type State,
  ModelType,
} from '@elizaos/core';
import { formatUsd } from '../utils/chainUtils';

const JUPITER_PRICE_API = 'https://api.jup.ag/price/v2';
const COINGECKO_PRICE_API = 'https://api.coingecko.com/api/v3/simple/price';

const POPULAR_TOKENS: Record<string, string> = {
  SOL: 'solana',
  ETH: 'ethereum',
  BTC: 'bitcoin',
  USDC: 'usd-coin',
  USDT: 'tether',
  BNB: 'binancecoin',
  MATIC: 'matic-network',
  AVAX: 'avalanche-2',
  ARB: 'arbitrum',
  OP: 'optimism',
  BONK: 'bonk',
  WIF: 'dogwifcoin',
  JUP: 'jupiter',
  PYTH: 'pyth-network',
};

const EXTRACT_PROMPT = `Extract the token the user wants to check the price of.
Return a JSON object with:
  - symbol: token ticker symbol in uppercase (string)
  - address: token contract address if mentioned (string or null)

User message: "{{message}}"
Respond ONLY with a valid JSON object.`;

export const getTokenPriceAction: Action = {
  name: 'GET_TOKEN_PRICE',
  description:
    'Fetches real-time price and 24h market data for any token on Solana or EVM chains.',

  similes: [
    'TOKEN_PRICE',
    'PRICE_CHECK',
    'CHECK_PRICE',
    'CRYPTO_PRICE',
    'COIN_PRICE',
    'MARKET_PRICE',
  ],

  examples: [
    [
      { user: 'user', content: { text: 'What is the price of SOL?' } },
      {
        user: 'agent',
        content: {
          text: 'Fetching SOL price...',
          action: 'GET_TOKEN_PRICE',
        },
      },
    ],
    [
      { user: 'user', content: { text: 'How much is ETH right now?' } },
      {
        user: 'agent',
        content: {
          text: 'Checking ETH market price...',
          action: 'GET_TOKEN_PRICE',
        },
      },
    ],
  ],

  validate: async (_runtime: IAgentRuntime, _message: Memory): Promise<boolean> => true,

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State,
    _options: Record<string, unknown>,
    callback: HandlerCallback
  ): Promise<void> => {
    try {
      const prompt = EXTRACT_PROMPT.replace('{{message}}', message.content.text ?? '');
      const raw = await runtime.useModel(ModelType.TEXT_SMALL, { prompt });

      let intent: { symbol: string; address: string | null };
      try {
        const cleaned = (raw as string).replace(/```json|```/g, '').trim();
        intent = JSON.parse(cleaned) as { symbol: string; address: string | null };
      } catch {
        await callback({
          text: 'Please specify a token symbol (e.g., "What is the price of ETH?")',
          thought: 'Could not extract token from message.',
        });
        return;
      }

      const symbol = intent.symbol?.toUpperCase() ?? '';
      const cgId = POPULAR_TOKENS[symbol];

      // ── Try CoinGecko (broad coverage) ────────────────────────────────────
      if (cgId) {
        const res = await fetch(
          `${COINGECKO_PRICE_API}?ids=${cgId}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true&include_24hr_vol=true`
        );

        if (res.ok) {
          const json = (await res.json()) as Record<string, {
            usd: number;
            usd_24h_change: number;
            usd_market_cap: number;
            usd_24h_vol: number;
          }>;

          const data = json[cgId];
          if (data) {
            const change = data.usd_24h_change;
            const changeStr = change >= 0 ? `+${change.toFixed(2)}%` : `${change.toFixed(2)}%`;
            const changeEmoji = change >= 0 ? '📈' : '📉';

            await callback({
              text: [
                `**${symbol}** ${changeEmoji}`,
                `Price: **${formatUsd(data.usd)}**`,
                `24h Change: ${changeStr}`,
                `24h Volume: ${formatUsd(data.usd_24h_vol)}`,
                `Market Cap: ${formatUsd(data.usd_market_cap)}`,
              ].join('\n'),
              thought: `${symbol} price: ${formatUsd(data.usd)}, 24h change: ${changeStr}`,
            });
            return;
          }
        }
      }

      // ── Fallback: Jupiter Price API for Solana-native tokens ──────────────
      if (intent.address) {
        const res = await fetch(`${JUPITER_PRICE_API}?ids=${intent.address}`);
        if (res.ok) {
          const json = (await res.json()) as { data: Record<string, { price: string }> };
          const priceData = json.data?.[intent.address];
          if (priceData) {
            await callback({
              text: `**${symbol}**: ${formatUsd(parseFloat(priceData.price))}`,
              thought: `Jupiter price for ${symbol}: ${priceData.price}`,
            });
            return;
          }
        }
      }

      await callback({
        text: `Could not find price data for **${symbol}**. Try providing the token contract address.`,
        thought: `No price data found for ${symbol}.`,
      });
    } catch (err) {
      await callback({
        text: `Price check failed: ${err instanceof Error ? err.message : String(err)}`,
        thought: 'Error during price fetch.',
      });
    }
  },
};
