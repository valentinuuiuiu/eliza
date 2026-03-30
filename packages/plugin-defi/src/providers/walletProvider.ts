/**
 * @file walletProvider.ts
 * @description Injects the agent's current wallet state into every LLM context window.
 *
 * This provider runs before each agent turn and gives the LLM awareness of:
 *   - Which chain is active
 *   - The agent's wallet address
 *   - Current token balances and USD values
 *   - Total portfolio value
 *
 * This context enables the agent to make informed DeFi decisions without
 * needing to explicitly call CHECK_BALANCE first.
 */

import {
  type Provider,
  type IAgentRuntime,
  type Memory,
  type State,
  ServiceType,
  type IWalletService,
} from '@elizaos/core';
import { formatUsd } from '../utils/chainUtils';

export const walletProvider: Provider = {
  name: 'WALLET_CONTEXT',
  description:
    'Provides the agent\'s current wallet balances, portfolio value, and active chain context.',

  get: async (runtime: IAgentRuntime, _message: Memory, _state: State): Promise<string> => {
    try {
      const wallet = runtime.getService<IWalletService>(ServiceType.WALLET);
      if (!wallet) return '';

      const chain = wallet.getChainDescriptor();
      const address = await wallet.getAddress();
      const portfolio = await wallet.getPortfolio();

      const lines: string[] = [
        `## Active Wallet`,
        `- Chain: ${chain.name} (${chain.family.toUpperCase()})`,
        `- Address: ${address}`,
        `- Total Portfolio Value: ${formatUsd(portfolio.totalValueUsd)}`,
        ``,
        `### Balances:`,
      ];

      for (const asset of portfolio.assets) {
        const symbol = asset.symbol ?? asset.address.slice(0, 8);
        const balance = asset.uiAmount?.toFixed(6) ?? '0';
        const value = asset.valueUsd ? ` (~${formatUsd(asset.valueUsd)})` : '';
        lines.push(`- ${symbol}: ${balance}${value}`);
      }

      lines.push(`_Last updated: ${portfolio.snapshotAt}_`);

      return lines.join('\n');
    } catch {
      return '';
    }
  },
};
