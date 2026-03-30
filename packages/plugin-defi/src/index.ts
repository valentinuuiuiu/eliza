/**
 * @file index.ts — @elizaos/plugin-defi
 *
 * ElizaOS chain-agnostic DeFi plugin.
 *
 * This plugin provides the actions, providers, and evaluators that give any
 * ElizaOS agent autonomous DeFi capabilities. It is chain-agnostic — it works
 * by resolving the active IWalletService and ISwapService from whichever
 * chain plugin is loaded (plugin-solana, plugin-evm, etc.).
 *
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │                        plugin-defi (this package)                       │
 * │                                                                         │
 * │  Actions:                  Providers:          Evaluators:              │
 * │  ● SWAP_TOKENS             ● WALLET_CONTEXT    ● DEFI_RISK_EVALUATOR    │
 * │  ● SEND_TOKEN              ● MARKET_CONTEXT    ● DEFI_TX_HISTORY        │
 * │  ● CHECK_BALANCE                                                        │
 * │  ● GET_TOKEN_PRICE                                                      │
 * └────────────────────────────────┬────────────────────────────────────────┘
 *                                  │ uses services from
 *                     ┌────────────┴───────────┐
 *             plugin-solana             plugin-evm
 *           (IWalletService +        (IWalletService +
 *            ISwapService via         ISwapService via
 *             Jupiter)                  1inch)
 *
 * Usage in character file:
 * ```json
 * {
 *   "plugins": [
 *     "@elizaos/plugin-solana",   // or plugin-evm
 *     "@elizaos/plugin-defi"      // always load after chain plugins
 *   ]
 * }
 * ```
 */

import type { Plugin } from '@elizaos/core';

import { checkBalanceAction } from './actions/checkBalance';
import { sendTokenAction } from './actions/sendToken';
import { swapTokensAction } from './actions/swapTokens';
import { getTokenPriceAction } from './actions/getTokenPrice';

import { walletProvider } from './providers/walletProvider';
import { marketProvider } from './providers/marketProvider';

import { riskEvaluator } from './evaluators/riskEvaluator';
import { txHistoryEvaluator } from './evaluators/txHistoryEvaluator';

// Re-exports for advanced users
export { checkBalanceAction } from './actions/checkBalance';
export { sendTokenAction } from './actions/sendToken';
export { swapTokensAction } from './actions/swapTokens';
export { getTokenPriceAction } from './actions/getTokenPrice';
export { walletProvider } from './providers/walletProvider';
export { marketProvider } from './providers/marketProvider';
export { riskEvaluator } from './evaluators/riskEvaluator';
export { txHistoryEvaluator } from './evaluators/txHistoryEvaluator';
export * from './utils/chainUtils';

const defiPlugin: Plugin = {
  name: 'plugin-defi',
  description:
    'Chain-agnostic DeFi plugin for ElizaOS — autonomous token swaps, transfers, portfolio tracking, and risk evaluation.',

  actions: [
    checkBalanceAction,
    sendTokenAction,
    swapTokensAction,
    getTokenPriceAction,
  ],

  providers: [
    walletProvider,
    marketProvider,
  ],

  evaluators: [
    riskEvaluator,
    txHistoryEvaluator,
  ],

  services: [],
};

export default defiPlugin;
