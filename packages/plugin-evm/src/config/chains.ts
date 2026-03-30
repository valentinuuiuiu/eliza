/**
 * @file chains.ts
 * @description EVM chain configuration registry.
 *
 * Maps ElizaOS ChainId values to their viem-compatible chain configuration,
 * default RPC endpoints, and 1inch aggregator router addresses.
 *
 * Adding a new EVM chain:
 *   1. Add an entry to EVM_CHAIN_CONFIGS
 *   2. Set the correct chainId (numeric EVM chain ID)
 *   3. Provide an RPC URL and 1inch router address
 *   4. Add the ChainId enum entry in @elizaos/core if not already present
 */

import { ChainId, type ChainDescriptor } from '@elizaos/core';

/** EVM-specific extended descriptor */
export interface EvmChainConfig extends ChainDescriptor {
  /** Numeric EVM chain ID (e.g., 1 for Ethereum mainnet) */
  evmChainId: number;
  /** 1inch v6 aggregation router address on this chain */
  oneInchRouterAddress?: string;
  /** Wrapped native token address (WETH, WMATIC, etc.) */
  wrappedNativeAddress: string;
  /** Multi-call3 contract for batched reads */
  multicall3Address?: string;
}

/**
 * Pseudo-address used to represent the native currency in ERC-20 contexts
 * (matches 1inch / most EVM aggregator conventions)
 */
export const NATIVE_TOKEN_ADDRESS = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';

export const EVM_CHAIN_CONFIGS: Record<string, EvmChainConfig> = {
  [ChainId.ETHEREUM]: {
    chainId: ChainId.ETHEREUM,
    evmChainId: 1,
    family: 'evm',
    name: 'Ethereum',
    nativeCurrency: { symbol: 'ETH', decimals: 18, address: NATIVE_TOKEN_ADDRESS },
    rpcUrl: 'https://eth.llamarpc.com',
    explorerUrl: 'https://etherscan.io',
    wrappedNativeAddress: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    oneInchRouterAddress: '0x111111125421cA6dc452d289314280a0f8842A65',
    multicall3Address: '0xcA11bde05977b3631167028862bE2a173976CA11',
  },
  [ChainId.BASE]: {
    chainId: ChainId.BASE,
    evmChainId: 8453,
    family: 'evm',
    name: 'Base',
    nativeCurrency: { symbol: 'ETH', decimals: 18, address: NATIVE_TOKEN_ADDRESS },
    rpcUrl: 'https://mainnet.base.org',
    explorerUrl: 'https://basescan.org',
    wrappedNativeAddress: '0x4200000000000000000000000000000000000006',
    oneInchRouterAddress: '0x111111125421cA6dc452d289314280a0f8842A65',
    multicall3Address: '0xcA11bde05977b3631167028862bE2a173976CA11',
  },
  [ChainId.ARBITRUM]: {
    chainId: ChainId.ARBITRUM,
    evmChainId: 42161,
    family: 'evm',
    name: 'Arbitrum One',
    nativeCurrency: { symbol: 'ETH', decimals: 18, address: NATIVE_TOKEN_ADDRESS },
    rpcUrl: 'https://arb1.arbitrum.io/rpc',
    explorerUrl: 'https://arbiscan.io',
    wrappedNativeAddress: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    oneInchRouterAddress: '0x111111125421cA6dc452d289314280a0f8842A65',
    multicall3Address: '0xcA11bde05977b3631167028862bE2a173976CA11',
  },
  [ChainId.OPTIMISM]: {
    chainId: ChainId.OPTIMISM,
    evmChainId: 10,
    family: 'evm',
    name: 'Optimism',
    nativeCurrency: { symbol: 'ETH', decimals: 18, address: NATIVE_TOKEN_ADDRESS },
    rpcUrl: 'https://mainnet.optimism.io',
    explorerUrl: 'https://optimistic.etherscan.io',
    wrappedNativeAddress: '0x4200000000000000000000000000000000000006',
    oneInchRouterAddress: '0x111111125421cA6dc452d289314280a0f8842A65',
    multicall3Address: '0xcA11bde05977b3631167028862bE2a173976CA11',
  },
  [ChainId.POLYGON]: {
    chainId: ChainId.POLYGON,
    evmChainId: 137,
    family: 'evm',
    name: 'Polygon',
    nativeCurrency: { symbol: 'MATIC', decimals: 18, address: NATIVE_TOKEN_ADDRESS },
    rpcUrl: 'https://polygon-rpc.com',
    explorerUrl: 'https://polygonscan.com',
    wrappedNativeAddress: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270',
    oneInchRouterAddress: '0x111111125421cA6dc452d289314280a0f8842A65',
    multicall3Address: '0xcA11bde05977b3631167028862bE2a173976CA11',
  },
  [ChainId.BSC]: {
    chainId: ChainId.BSC,
    evmChainId: 56,
    family: 'evm',
    name: 'BNB Chain',
    nativeCurrency: { symbol: 'BNB', decimals: 18, address: NATIVE_TOKEN_ADDRESS },
    rpcUrl: 'https://bsc-dataseed1.binance.org',
    explorerUrl: 'https://bscscan.com',
    wrappedNativeAddress: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    oneInchRouterAddress: '0x111111125421cA6dc452d289314280a0f8842A65',
    multicall3Address: '0xcA11bde05977b3631167028862bE2a173976CA11',
  },
  [ChainId.AVALANCHE]: {
    chainId: ChainId.AVALANCHE,
    evmChainId: 43114,
    family: 'evm',
    name: 'Avalanche C-Chain',
    nativeCurrency: { symbol: 'AVAX', decimals: 18, address: NATIVE_TOKEN_ADDRESS },
    rpcUrl: 'https://api.avax.network/ext/bc/C/rpc',
    explorerUrl: 'https://snowtrace.io',
    wrappedNativeAddress: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7',
    oneInchRouterAddress: '0x111111125421cA6dc452d289314280a0f8842A65',
    multicall3Address: '0xcA11bde05977b3631167028862bE2a173976CA11',
  },
};

/** Convenience: get chain config or throw */
export function getEvmChainConfig(chainId: string): EvmChainConfig {
  const cfg = EVM_CHAIN_CONFIGS[chainId];
  if (!cfg) {
    throw new Error(
      `[plugin-evm] Unknown EVM chainId: "${chainId}". ` +
      `Supported: ${Object.keys(EVM_CHAIN_CONFIGS).join(', ')}`
    );
  }
  return cfg;
}

/** Returns environment-variable override for a chain's RPC URL */
export function resolveRpcUrl(chainId: string, runtimeGetSetting: (key: string) => string | undefined): string {
  const envKey = `EVM_RPC_${chainId.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
  return (
    runtimeGetSetting(envKey) ??
    process.env[envKey] ??
    runtimeGetSetting('EVM_RPC_URL') ??
    process.env.EVM_RPC_URL ??
    getEvmChainConfig(chainId).rpcUrl ??
    ''
  );
}
