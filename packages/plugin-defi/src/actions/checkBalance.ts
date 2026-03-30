/**
 * @file checkBalance.ts
 * @description CHECK_BALANCE action — queries and formats the agent's wallet portfolio.
 *
 * The agent responds with a full portfolio snapshot: native + token balances,
 * USD valuations, and a total portfolio value.
 *
 * Examples:
 *   "What's my wallet balance?"
 *   "Show me my portfolio"
 *   "How much SOL do I have?"
 *   "Check my ETH balance on Base"
 */

import {
  type Action,
  type HandlerCallback,
  type IAgentRuntime,
  type Memory,
  type State,
} from '@elizaos/core';
import { getWalletService, formatUsd, truncateAddress } from '../utils/chainUtils';

export const checkBalanceAction: Action = {
  name: 'CHECK_BALANCE',
  description:
    'Retrieves and displays the agent wallet\'s current token balances and total USD portfolio value across all loaded chain plugins.',

  similes: [
    'GET_BALANCE',
    'SHOW_PORTFOLIO',
    'MY_WALLET',
    'WALLET_BALANCE',
    'CHECK_WALLET',
    'PORTFOLIO',
  ],

  examples: [
    [
      { user: 'user', content: { text: 'What is my wallet balance?' } },
      {
        user: 'agent',
        content: {
          text: 'Checking your wallet portfolio...',
          action: 'CHECK_BALANCE',
        },
      },
    ],
    [
      { user: 'user', content: { text: 'How much ETH do I have?' } },
      {
        user: 'agent',
        content: {
          text: 'Fetching your ETH balance...',
          action: 'CHECK_BALANCE',
        },
      },
    ],
  ],

  validate: async (runtime: IAgentRuntime, _message: Memory): Promise<boolean> => {
    try {
      getWalletService(runtime);
      return true;
    } catch {
      return false;
    }
  },

  handler: async (
    runtime: IAgentRuntime,
    _message: Memory,
    _state: State,
    _options: Record<string, unknown>,
    callback: HandlerCallback
  ): Promise<void> => {
    try {
      const wallet = getWalletService(runtime);
      const chain = wallet.getChainDescriptor();
      const address = await wallet.getAddress();
      const portfolio = await wallet.getPortfolio();

      // Format output
      const lines: string[] = [
        `**Wallet Portfolio** (${chain.name})`,
        `Address: \`${truncateAddress(address)}\``,
        ``,
        `| Token | Balance | Price | Value |`,
        `|-------|---------|-------|-------|`,
      ];

      for (const asset of portfolio.assets) {
        const symbol = asset.symbol ?? asset.address.slice(0, 6);
        const balance = asset.uiAmount?.toFixed(6) ?? '0';
        const price = asset.priceUsd ? formatUsd(asset.priceUsd) : '—';
        const value = asset.valueUsd ? formatUsd(asset.valueUsd) : '—';
        lines.push(`| ${symbol} | ${balance} | ${price} | ${value} |`);
      }

      lines.push('');
      lines.push(`**Total Portfolio Value: ${formatUsd(portfolio.totalValueUsd)}**`);
      lines.push(`_Snapshot: ${portfolio.snapshotAt}_`);

      await callback({
        text: lines.join('\n'),
        thought: `Retrieved wallet portfolio on ${chain.name}. Total value: ${formatUsd(portfolio.totalValueUsd)}.`,
      });
    } catch (err) {
      await callback({
        text: `Failed to retrieve balance: ${err instanceof Error ? err.message : String(err)}`,
        thought: 'Wallet balance check failed.',
      });
    }
  },
};
