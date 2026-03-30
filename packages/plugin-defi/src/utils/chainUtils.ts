/**
 * @file chainUtils.ts
 * @description Shared utilities for plugin-defi — chain detection, service resolution,
 * amount parsing, and error formatting.
 */

import {
  type IAgentRuntime,
  ServiceType,
  type IWalletService,
  type ISwapService,
} from '@elizaos/core';

/**
 * Resolves the active IWalletService from the runtime.
 * Throws a descriptive error if no wallet plugin is loaded.
 */
export function getWalletService(runtime: IAgentRuntime): IWalletService {
  const svc = runtime.getService<IWalletService>(ServiceType.WALLET);
  if (!svc) {
    throw new Error(
      'No wallet service found. Load @elizaos/plugin-solana or @elizaos/plugin-evm in your character\'s plugins array.'
    );
  }
  return svc;
}

/**
 * Resolves the active ISwapService from the runtime.
 * Throws a descriptive error if no swap plugin is loaded.
 */
export function getSwapService(runtime: IAgentRuntime): ISwapService {
  const svc = runtime.getService<ISwapService>(ServiceType.SWAP);
  if (!svc) {
    throw new Error(
      'No swap service found. Load @elizaos/plugin-solana (Jupiter) or @elizaos/plugin-evm (1inch) in your character\'s plugins array.'
    );
  }
  return svc;
}

/**
 * Converts a human-readable amount string and decimals into a raw integer string.
 * Example: toRawAmount('1.5', 9) → '1500000000'
 */
export function toRawAmount(humanAmount: string, decimals: number): string {
  const [whole, frac = ''] = humanAmount.split('.');
  const paddedFrac = frac.padEnd(decimals, '0').slice(0, decimals);
  const raw = BigInt(whole) * BigInt(10 ** decimals) + BigInt(paddedFrac);
  return raw.toString();
}

/**
 * Converts a raw integer string into human-readable decimal form.
 * Example: fromRawAmount('1500000000', 9) → '1.5'
 */
export function fromRawAmount(raw: string, decimals: number): string {
  const bn = BigInt(raw);
  const divisor = BigInt(10 ** decimals);
  const whole = bn / divisor;
  const frac = bn % divisor;
  const fracStr = frac.toString().padStart(decimals, '0').replace(/0+$/, '');
  return fracStr ? `${whole}.${fracStr}` : whole.toString();
}

/**
 * Formats a USD value for display.
 * Example: formatUsd(1234567.89) → '$1,234,567.89'
 */
export function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * Truncates a blockchain address for display.
 * Example: truncateAddress('0xAbCd...EfGh', 6, 4) → '0xAbCd...EfGh'
 */
export function truncateAddress(address: string, prefixLen = 6, suffixLen = 4): string {
  if (address.length <= prefixLen + suffixLen) return address;
  return `${address.slice(0, prefixLen)}...${address.slice(-suffixLen)}`;
}

/**
 * Builds an explorer URL for a transaction hash.
 * Falls back to a chain-agnostic format if explorerUrl is not available.
 */
export function buildExplorerUrl(explorerUrl: string | undefined, txHash: string): string {
  if (!explorerUrl) return `tx: ${txHash}`;
  return `${explorerUrl}/tx/${txHash}`;
}

/**
 * Safely parses a float, returning 0 for invalid inputs.
 */
export function safeParseFloat(value: string | undefined): number {
  if (!value) return 0;
  const n = parseFloat(value);
  return isNaN(n) ? 0 : n;
}

/**
 * Validates that an address is non-empty and has plausible format.
 * Does not do full checksum validation — that is chain-specific.
 */
export function isPlausibleAddress(address: string): boolean {
  if (!address || address.length < 10) return false;
  // EVM: 0x + 40 hex chars
  if (/^0x[0-9a-fA-F]{40}$/.test(address)) return true;
  // Solana: base58, 32–44 chars
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return true;
  // Cosmos bech32
  if (/^[a-z]+1[a-z0-9]{38,}$/.test(address)) return true;
  return false;
}
