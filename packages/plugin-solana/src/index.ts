/**
 * @file index.ts — @elizaos/plugin-solana
 *
 * ElizaOS plugin for the Solana blockchain.
 *
 * Registers:
 *   Services:
 *     • SolanaChainService  — Solana RPC connectivity (ServiceType.CHAIN)
 *     • SolanaWalletService — SOL/SPL wallet + key management (ServiceType.WALLET)
 *     • JupiterSwapService  — Best-route token swaps via Jupiter (ServiceType.SWAP)
 *
 * Required character.settings.secrets:
 *   SOLANA_PRIVATE_KEY   — base58-encoded Solana private key
 *
 * Optional:
 *   SOLANA_RPC_URL       — custom RPC endpoint
 *   SOLANA_NETWORK       — 'mainnet-beta' | 'devnet' (default: mainnet-beta)
 *   JUPITER_API_URL      — custom Jupiter API endpoint
 *   SOLANA_SLIPPAGE_BPS  — default slippage in bps (default: 50)
 *
 * Usage in character file:
 * ```json
 * {
 *   "plugins": ["@elizaos/plugin-solana"],
 *   "settings": {
 *     "secrets": {
 *       "SOLANA_PRIVATE_KEY": "your-base58-private-key"
 *     }
 *   }
 * }
 * ```
 */

import type { Plugin } from '@elizaos/core';
import { SolanaChainService } from './services/solanaChainService';
import { SolanaWalletService } from './services/solanaWalletService';
import { JupiterSwapService } from './services/jupiterSwapService';

export { SolanaChainService } from './services/solanaChainService';
export { SolanaWalletService } from './services/solanaWalletService';
export { JupiterSwapService } from './services/jupiterSwapService';

const solanaPlugin: Plugin = {
  name: 'plugin-solana',
  description:
    'Solana blockchain plugin for ElizaOS — SVM wallet management, SPL token transfers, and Jupiter aggregator swaps.',
  services: [SolanaChainService, SolanaWalletService, JupiterSwapService],
  actions: [],
  providers: [],
  evaluators: [],
};

export default solanaPlugin;
