/**
 * @file index.ts — @elizaos/plugin-evm
 *
 * ElizaOS plugin for EVM-compatible blockchains.
 *
 * Registers:
 *   Services:
 *     • EvmWalletService    — multi-chain EVM wallet + key management (ServiceType.WALLET)
 *     • OneInchSwapService  — best-route token swaps via 1inch v6 (ServiceType.SWAP)
 *
 * Supported chains (configurable via EVM_CHAIN_ID):
 *   • Ethereum (evm:1)
 *   • Base (evm:8453)
 *   • Arbitrum One (evm:42161)
 *   • Optimism (evm:10)
 *   • Polygon (evm:137)
 *   • BNB Chain (evm:56)
 *   • Avalanche C-Chain (evm:43114)
 *
 * Required character.settings.secrets:
 *   EVM_PRIVATE_KEY    — 0x-prefixed hex private key (64 chars)
 *
 * Optional:
 *   EVM_CHAIN_ID       — default chain (default: evm:1)
 *   ONEINCH_API_KEY    — 1inch dev portal API key (required for prod)
 *   EVM_SLIPPAGE_BPS   — swap slippage in bps (default: 100)
 *   EVM_RPC_<CHAIN>    — per-chain RPC URL override
 *
 * Usage in character file:
 * ```json
 * {
 *   "plugins": ["@elizaos/plugin-evm"],
 *   "settings": {
 *     "secrets": {
 *       "EVM_PRIVATE_KEY": "0x...",
 *       "ONEINCH_API_KEY": "..."
 *     },
 *     "EVM_CHAIN_ID": "evm:8453"
 *   }
 * }
 * ```
 */

import type { Plugin } from '@elizaos/core';
import { EvmWalletService } from './services/evmWalletService';
import { OneInchSwapService } from './services/oneInchSwapService';

export { EvmWalletService } from './services/evmWalletService';
export { OneInchSwapService } from './services/oneInchSwapService';
export { EVM_CHAIN_CONFIGS, NATIVE_TOKEN_ADDRESS, getEvmChainConfig } from './config/chains';
export type { EvmChainConfig } from './config/chains';

const evmPlugin: Plugin = {
  name: 'plugin-evm',
  description:
    'EVM blockchain plugin for ElizaOS — multi-chain wallet management, ERC-20 token transfers, and 1inch aggregator swaps across Ethereum, Base, Arbitrum, Optimism, Polygon, BSC, and Avalanche.',
  services: [EvmWalletService, OneInchSwapService],
  actions: [],
  providers: [],
  evaluators: [],
};

export default evmPlugin;
