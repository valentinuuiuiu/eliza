/**
 * @file evmWalletService.ts
 * @description IWalletService implementation for EVM-compatible blockchains.
 *
 * Uses viem (https://viem.sh) for all on-chain interactions — a modern, lightweight
 * TypeScript-native alternative to ethers.js.
 *
 * Supports:
 *   - All chains in EVM_CHAIN_CONFIGS (Ethereum, Base, Arbitrum, Optimism, Polygon, BSC, Avalanche)
 *   - Native currency transfers (ETH, MATIC, BNB, AVAX, …)
 *   - ERC-20 token transfers
 *   - Arbitrary transaction signing and broadcasting
 *   - Portfolio valuation via CoinGecko public API
 *
 * Configuration (character.settings.secrets or env):
 *   EVM_PRIVATE_KEY        — 0x-prefixed 64-char hex private key
 *   EVM_CHAIN_ID           — default chain ID (default: evm:1 = Ethereum mainnet)
 *   EVM_RPC_<CHAIN_ID>     — per-chain RPC override (e.g., EVM_RPC_EVM_8453 for Base)
 */

import {
  createWalletClient,
  createPublicClient,
  http,
  parseEther,
  parseUnits,
  formatUnits,
  type WalletClient,
  type PublicClient,
  type Hash,
  type TransactionReceipt as ViemReceipt,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  type ChainDescriptor,
  type ChainTransaction,
  type ChainOperationResult,
  type WalletPortfolio,
  type WalletAsset,
  type TokenBalance,
  type TransactionReceipt,
  ServiceType,
  IWalletService,
  ChainId,
  EventType,
} from '@elizaos/core';
import type { IAgentRuntime } from '@elizaos/core';
import { getEvmChainConfig, resolveRpcUrl, NATIVE_TOKEN_ADDRESS, type EvmChainConfig } from '../config/chains';

/** Minimal ERC-20 ABI for balanceOf, transfer, decimals, symbol */
const ERC20_ABI = [
  { inputs: [{ name: 'account', type: 'address' }], name: 'balanceOf', outputs: [{ type: 'uint256' }], stateMutability: 'view', type: 'function' },
  { inputs: [], name: 'decimals', outputs: [{ type: 'uint8' }], stateMutability: 'view', type: 'function' },
  { inputs: [], name: 'symbol', outputs: [{ type: 'string' }], stateMutability: 'view', type: 'function' },
  { inputs: [], name: 'name', outputs: [{ type: 'string' }], stateMutability: 'view', type: 'function' },
  {
    inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }],
    name: 'transfer',
    outputs: [{ type: 'bool' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;

export class EvmWalletService extends IWalletService {
  static override readonly serviceType = ServiceType.WALLET;

  private account!: ReturnType<typeof privateKeyToAccount>;
  private walletClient!: WalletClient;
  private publicClient!: PublicClient;
  private chainConfig!: EvmChainConfig;

  public readonly capabilityDescription =
    'Manages an EVM wallet — ETH/token balances, transfers, and arbitrary transaction signing across Ethereum, Base, Arbitrum, Optimism, Polygon, BSC, and Avalanche.';

  static async start(runtime: IAgentRuntime): Promise<EvmWalletService> {
    const svc = new EvmWalletService(runtime);
    await svc.initialize();
    return svc;
  }

  private async initialize(): Promise<void> {
    // ── Key loading ──────────────────────────────────────────────────────────
    const rawKey =
      this.runtime.getSetting('EVM_PRIVATE_KEY') ??
      process.env.EVM_PRIVATE_KEY;

    if (!rawKey) {
      throw new Error(
        '[EvmWalletService] EVM_PRIVATE_KEY not set in character.settings.secrets or environment.'
      );
    }

    const privateKey = (rawKey.startsWith('0x') ? rawKey : `0x${rawKey}`) as `0x${string}`;
    this.account = privateKeyToAccount(privateKey);

    // ── Chain selection ──────────────────────────────────────────────────────
    const defaultChainId =
      this.runtime.getSetting('EVM_CHAIN_ID') ??
      process.env.EVM_CHAIN_ID ??
      ChainId.ETHEREUM;

    this.chainConfig = getEvmChainConfig(defaultChainId);

    const rpcUrl = resolveRpcUrl(
      defaultChainId,
      (k) => this.runtime.getSetting(k) ?? undefined
    );

    // ── viem clients ─────────────────────────────────────────────────────────
    const transport = http(rpcUrl);

    // viem requires a chain object; we construct a minimal one
    const viemChain = this.buildViemChain(this.chainConfig);

    this.publicClient = createPublicClient({ chain: viemChain, transport });
    this.walletClient = createWalletClient({ account: this.account, chain: viemChain, transport });
  }

  /** Constructs a minimal viem Chain object from our config */
  private buildViemChain(cfg: EvmChainConfig) {
    return {
      id: cfg.evmChainId,
      name: cfg.name,
      nativeCurrency: {
        name: cfg.nativeCurrency.symbol,
        symbol: cfg.nativeCurrency.symbol,
        decimals: cfg.nativeCurrency.decimals,
      },
      rpcUrls: { default: { http: [cfg.rpcUrl ?? ''] } },
    };
  }

  getChainDescriptor(): ChainDescriptor {
    return {
      chainId: this.chainConfig.chainId,
      family: 'evm',
      name: this.chainConfig.name,
      nativeCurrency: this.chainConfig.nativeCurrency,
      rpcUrl: this.chainConfig.rpcUrl,
      explorerUrl: this.chainConfig.explorerUrl,
    };
  }

  async getAddress(_index = 0): Promise<string> {
    return this.account.address;
  }

  async getNativeBalance(owner?: string): Promise<number> {
    const address = (owner ?? this.account.address) as `0x${string}`;
    const wei = await this.publicClient.getBalance({ address });
    return parseFloat(formatUnits(wei, 18));
  }

  async getTokenBalance(tokenAddress: string, owner?: string): Promise<TokenBalance | null> {
    try {
      if (tokenAddress.toLowerCase() === NATIVE_TOKEN_ADDRESS.toLowerCase()) {
        const balance = await this.getNativeBalance(owner);
        return {
          address: tokenAddress,
          balance: (BigInt(Math.round(balance * 1e18))).toString(),
          decimals: 18,
          uiAmount: balance,
          symbol: this.chainConfig.nativeCurrency.symbol,
        };
      }

      const contract = tokenAddress as `0x${string}`;
      const ownerAddr = (owner ?? this.account.address) as `0x${string}`;

      const [rawBalance, decimals, symbol] = await Promise.all([
        this.publicClient.readContract({ address: contract, abi: ERC20_ABI, functionName: 'balanceOf', args: [ownerAddr] }) as Promise<bigint>,
        this.publicClient.readContract({ address: contract, abi: ERC20_ABI, functionName: 'decimals' }) as Promise<number>,
        this.publicClient.readContract({ address: contract, abi: ERC20_ABI, functionName: 'symbol' }) as Promise<string>,
      ]);

      const uiAmount = parseFloat(formatUnits(rawBalance, decimals));
      return {
        address: tokenAddress,
        balance: rawBalance.toString(),
        decimals,
        uiAmount,
        symbol,
      };
    } catch {
      return null;
    }
  }

  async getBalances(_owner?: string): Promise<TokenBalance[]> {
    // Returns native balance only; ERC-20 enumeration requires token list or indexer
    const nativeBalance = await this.getNativeBalance(_owner);
    return [
      {
        address: NATIVE_TOKEN_ADDRESS,
        balance: (BigInt(Math.round(nativeBalance * 1e18))).toString(),
        decimals: 18,
        uiAmount: nativeBalance,
        symbol: this.chainConfig.nativeCurrency.symbol,
        name: this.chainConfig.name,
      },
    ];
  }

  async getPortfolio(owner?: string): Promise<WalletPortfolio> {
    const balances = await this.getBalances(owner);
    const chainId = this.chainConfig.chainId;

    // Price via CoinGecko (free tier, no key)
    const cgIdMap: Record<string, string> = {
      ETH: 'ethereum',
      MATIC: 'matic-network',
      BNB: 'binancecoin',
      AVAX: 'avalanche-2',
    };
    const nativeSymbol = this.chainConfig.nativeCurrency.symbol;
    const cgId = cgIdMap[nativeSymbol] ?? nativeSymbol.toLowerCase();

    let nativePriceUsd = 0;
    try {
      const res = await fetch(
        `https://api.coingecko.com/api/v3/simple/price?ids=${cgId}&vs_currencies=usd`
      );
      if (res.ok) {
        const json = (await res.json()) as Record<string, { usd: number }>;
        nativePriceUsd = json[cgId]?.usd ?? 0;
      }
    } catch {
      // Non-fatal
    }

    const assets: WalletAsset[] = balances.map((b) => {
      const priceUsd = nativePriceUsd;
      const valueUsd = (b.uiAmount ?? 0) * priceUsd;
      return { ...b, chain: chainId, priceUsd, valueUsd };
    });

    return {
      totalValueUsd: assets.reduce((s, a) => s + (a.valueUsd ?? 0), 0),
      assets,
      snapshotAt: new Date().toISOString(),
    };
  }

  // ─── Transaction methods ───────────────────────────────────────────────────

  async signAndSend(tx: ChainTransaction): Promise<ChainOperationResult> {
    try {
      // tx.data is expected to be a hex-encoded serialised EVM transaction
      const txHash = await this.walletClient.sendRawTransaction({
        serializedTransaction: tx.data as `0x${string}`,
      });

      await this.runtime.emitEvent(EventType.TRANSACTION_SUBMITTED, {
        runtime: this.runtime,
        source: 'plugin-evm',
        chainId: tx.chainId,
        txHash,
        result: { success: true, txHash },
        description: tx.description,
        signerAddress: this.account.address,
      });

      const receipt = await this.waitForReceipt(txHash);
      const success = receipt.status === 'success';

      const elizaReceipt: TransactionReceipt = {
        chainId: tx.chainId,
        txHash,
        blockNumber: Number(receipt.blockNumber),
        success,
        fee: receipt.gasUsed
          ? formatUnits(receipt.gasUsed * (receipt.effectiveGasPrice ?? 0n), 18)
          : undefined,
        explorerUrl: `${this.chainConfig.explorerUrl}/tx/${txHash}`,
      };

      await this.runtime.emitEvent(
        success ? EventType.TRANSACTION_CONFIRMED : EventType.TRANSACTION_FAILED,
        {
          runtime: this.runtime,
          source: 'plugin-evm',
          chainId: tx.chainId,
          txHash,
          result: { success, txHash, receipt: elizaReceipt },
          description: tx.description,
        }
      );

      return { success, txHash, receipt: elizaReceipt };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return { success: false, error };
    }
  }

  async transferNative(to: string, amount: string): Promise<ChainOperationResult> {
    try {
      const txHash = await this.walletClient.sendTransaction({
        account: this.account,
        to: to as `0x${string}`,
        value: parseEther(amount),
        chain: this.buildViemChain(this.chainConfig),
      });

      await this.runtime.emitEvent(EventType.TRANSFER_EXECUTED, {
        runtime: this.runtime,
        source: 'plugin-evm',
        chainId: this.chainConfig.chainId,
        txHash,
        result: { success: true, txHash },
        tokenAddress: NATIVE_TOKEN_ADDRESS,
        tokenSymbol: this.chainConfig.nativeCurrency.symbol,
        amount,
        fromAddress: this.account.address,
        toAddress: to,
      });

      const receipt = await this.waitForReceipt(txHash);
      const success = receipt.status === 'success';
      return { success, txHash };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async transferToken(
    tokenAddress: string,
    to: string,
    amount: string
  ): Promise<ChainOperationResult> {
    try {
      const contract = tokenAddress as `0x${string}`;
      const decimals = await this.publicClient.readContract({
        address: contract,
        abi: ERC20_ABI,
        functionName: 'decimals',
      }) as number;

      const rawAmount = parseUnits(amount, decimals);

      const txHash = await this.walletClient.writeContract({
        address: contract,
        abi: ERC20_ABI,
        functionName: 'transfer',
        args: [to as `0x${string}`, rawAmount],
        account: this.account,
        chain: this.buildViemChain(this.chainConfig),
      });

      await this.runtime.emitEvent(EventType.TRANSFER_EXECUTED, {
        runtime: this.runtime,
        source: 'plugin-evm',
        chainId: this.chainConfig.chainId,
        txHash,
        result: { success: true, txHash },
        tokenAddress,
        amount,
        fromAddress: this.account.address,
        toAddress: to,
      });

      const receipt = await this.waitForReceipt(txHash);
      return { success: receipt.status === 'success', txHash };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private async waitForReceipt(txHash: Hash): Promise<ViemReceipt> {
    return this.publicClient.waitForTransactionReceipt({ hash: txHash });
  }

  /** Exposes viem publicClient for internal plugin use (e.g., 1inch swap building) */
  getPublicClient(): PublicClient {
    return this.publicClient;
  }

  /** Exposes viem walletClient for internal plugin use */
  getWalletClient(): WalletClient {
    return this.walletClient;
  }

  getEvmChainConfig(): EvmChainConfig {
    return this.chainConfig;
  }

  async stop(): Promise<void> {
    // viem clients are stateless — no teardown needed
  }
}
