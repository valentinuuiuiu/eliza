/**
 * @file solanaChainService.ts
 * @description IChainService implementation for the Solana Virtual Machine (SVM).
 *
 * Provides low-level RPC connectivity to Solana mainnet/devnet via @solana/web3.js.
 * Used internally by SolanaWalletService and exposed for advanced plugin use cases.
 *
 * Configuration (character.settings.secrets or env):
 *   SOLANA_RPC_URL   — custom RPC endpoint (optional, defaults to mainnet-beta public)
 *   SOLANA_NETWORK   — 'mainnet-beta' | 'devnet' | 'testnet' (default: 'mainnet-beta')
 */

import {
  Connection,
  PublicKey,
  type VersionedTransactionResponse,
  type BlockhashWithExpiryBlockHeight,
} from '@solana/web3.js';
import {
  type ChainDescriptor,
  type ChainTransaction,
  type TransactionReceipt,
  ChainId,
  IChainService,
  ServiceType,
} from '@elizaos/core';
import type { IAgentRuntime } from '@elizaos/core';

const DEFAULT_RPC: Record<string, string> = {
  'mainnet-beta': 'https://api.mainnet-beta.solana.com',
  devnet: 'https://api.devnet.solana.com',
  testnet: 'https://api.testnet.solana.com',
};

export class SolanaChainService extends IChainService {
  static override readonly serviceType = ServiceType.CHAIN;

  private connection!: Connection;
  private network: string = 'mainnet-beta';
  private rpcUrl: string = DEFAULT_RPC['mainnet-beta'];

  public readonly capabilityDescription =
    'Provides Solana RPC connectivity, block data, and transaction confirmation.';

  static async start(runtime: IAgentRuntime): Promise<SolanaChainService> {
    const svc = new SolanaChainService(runtime);
    await svc.initialize();
    return svc;
  }

  private async initialize(): Promise<void> {
    this.network =
      this.runtime.getSetting('SOLANA_NETWORK') ??
      process.env.SOLANA_NETWORK ??
      'mainnet-beta';

    this.rpcUrl =
      this.runtime.getSetting('SOLANA_RPC_URL') ??
      process.env.SOLANA_RPC_URL ??
      DEFAULT_RPC[this.network] ??
      DEFAULT_RPC['mainnet-beta'];

    this.connection = new Connection(this.rpcUrl, 'confirmed');
  }

  /** Returns the underlying @solana/web3.js Connection for plugin-internal use */
  getConnection(): Connection {
    return this.connection;
  }

  getChainDescriptor(): ChainDescriptor {
    return {
      chainId: this.network === 'devnet' ? ChainId.SOLANA_DEVNET : ChainId.SOLANA,
      family: 'svm',
      name: `Solana (${this.network})`,
      nativeCurrency: {
        symbol: 'SOL',
        decimals: 9,
        address: 'native',
      },
      rpcUrl: this.rpcUrl,
      explorerUrl: this.network === 'mainnet-beta'
        ? 'https://solscan.io'
        : `https://solscan.io/?cluster=${this.network}`,
      isTestnet: this.network !== 'mainnet-beta',
    };
  }

  async getBlockNumber(): Promise<number> {
    return this.connection.getSlot('confirmed');
  }

  async estimateFee(_tx: ChainTransaction): Promise<string> {
    // Solana fees are deterministic: 5000 lamports per signature by default
    // Priority fees are variable — we return base fee here
    const lamportsPerSig = 5000;
    return (lamportsPerSig / 1e9).toFixed(9); // SOL
  }

  async waitForConfirmation(txHash: string, timeoutMs = 60_000): Promise<TransactionReceipt> {
    const chainDescriptor = this.getChainDescriptor();
    const startTime = Date.now();

    while (Date.now() - startTime < timeoutMs) {
      const result: VersionedTransactionResponse | null =
        await this.connection.getTransaction(txHash, {
          maxSupportedTransactionVersion: 0,
          commitment: 'confirmed',
        });

      if (result !== null) {
        const success = result.meta?.err === null;
        const slot = result.slot;
        const blockTime = result.blockTime ?? undefined;

        return {
          chainId: chainDescriptor.chainId,
          txHash,
          blockNumber: slot,
          blockTimestamp: blockTime,
          success,
          fee: result.meta?.fee ? (result.meta.fee / 1e9).toFixed(9) : undefined,
          error: success ? undefined : JSON.stringify(result.meta?.err),
          explorerUrl: `${chainDescriptor.explorerUrl}/tx/${txHash}`,
        };
      }

      // Poll every 2 seconds
      await new Promise((r) => setTimeout(r, 2000));
    }

    return {
      chainId: chainDescriptor.chainId,
      txHash,
      success: false,
      error: `Transaction not confirmed within ${timeoutMs}ms`,
    };
  }

  async call<T = unknown>(method: string, params?: unknown[]): Promise<T> {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params ?? [] });
    const res = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    const json = (await res.json()) as { result?: T; error?: { message: string } };
    if (json.error) throw new Error(`Solana RPC error: ${json.error.message}`);
    return json.result as T;
  }

  async getLatestBlockhash(): Promise<BlockhashWithExpiryBlockHeight> {
    return this.connection.getLatestBlockhash('confirmed');
  }

  async stop(): Promise<void> {
    // Connection has no explicit close; subscription cleanup handled separately
  }
}
