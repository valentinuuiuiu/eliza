/**
 * @file marketProvider.ts
 * @description Injects live market data for top tokens into the agent's context.
 *
 * Fetches prices and 24h changes for a configurable watchlist of tokens.
 * This gives the LLM situational market awareness for better DeFi decisions.
 *
 * Configuration:
 *   DEFI_MARKET_WATCHLIST — comma-separated CoinGecko IDs (default: top 10 by market cap)
 */

import {
  type Provider,
  type IAgentRuntime,
  type Memory,
  type State,
} from '@elizaos/core';
import { formatUsd } from '../utils/chainUtils';

const DEFAULT_WATCHLIST = [
  'solana',
  'ethereum',
  'bitcoin',
  'usd-coin',
  'tether',
  'binancecoin',
  'matic-network',
  'avalanche-2',
  'arbitrum',
  'optimism',
];

interface CoinGeckoSimplePrice {
  usd: number;
  usd_24h_change: number;
}

export const marketProvider: Provider = {
  name: 'MARKET_CONTEXT',
  description:
    'Injects live market prices and 24h changes for top tokens into agent context.',

  get: async (runtime: IAgentRuntime, _message: Memory, _state: State): Promise<string> => {
    try {
      const watchlistSetting =
        runtime.getSetting('DEFI_MARKET_WATCHLIST') ??
        process.env.DEFI_MARKET_WATCHLIST;

      const watchlist = watchlistSetting
        ? watchlistSetting.split(',').map((s) => s.trim())
        : DEFAULT_WATCHLIST;

      const res = await fetch(
        `https://api.coingecko.com/api/v3/simple/price` +
        `?ids=${watchlist.join(',')}` +
        `&vs_currencies=usd&include_24hr_change=true`
      );

      if (!res.ok) return '';

      const data = (await res.json()) as Record<string, CoinGeckoSimplePrice>;

      const lines: string[] = [
        `## Live Market Prices`,
      ];

      const symbolMap: Record<string, string> = {
        solana: 'SOL',
        ethereum: 'ETH',
        bitcoin: 'BTC',
        'usd-coin': 'USDC',
        tether: 'USDT',
        binancecoin: 'BNB',
        'matic-network': 'MATIC',
        'avalanche-2': 'AVAX',
        arbitrum: 'ARB',
        optimism: 'OP',
      };

      for (const [cgId, price] of Object.entries(data)) {
        const symbol = symbolMap[cgId] ?? cgId.toUpperCase();
        const change = price.usd_24h_change ?? 0;
        const arrow = change >= 0 ? '▲' : '▼';
        lines.push(
          `- ${symbol}: ${formatUsd(price.usd)} (${arrow} ${Math.abs(change).toFixed(2)}% 24h)`
        );
      }

      return lines.join('\n');
    } catch {
      return '';
    }
  },
};
