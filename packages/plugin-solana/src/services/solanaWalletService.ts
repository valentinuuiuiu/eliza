/**
 * @file solanaWalletService.ts
 * @description IWalletService implementation for the Solana blockchain.
 *
 * Handles:
 *   - Key loading from character.settings.secrets (base58 private key)
 *   - Native SOL balance queries
 *   - SPL token balance queries (using @solana/spl-token)
 *   - SOL transfers
 *   - SPL token transfers
 *   - Arbitrary transaction signing and broadcasting
 *   - Portfolio aggregation with USD valuation (via Birdeye/Jupiter price API)
 *
 * Configuration (character.settings.secrets or env):
 *   SOLANA_PRIVATE_KEY  — base58-encoded private key
 *   SOLANA_RPC_URL      — optional custom RPC endpoint
 */

import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  VersionedTransaction,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import {
  getOrCreateAssociatedTokenAccount,
  createTransferInstruction,
  getMint,
  getAccount,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import bs58 from 'bs58';
import {
  type ChainDescriptor,
  type ChainTransaction,
  type ChainOperationResult,
  type WalletPortfolio,
  type WalletAsset,
  type TokenBalance,
  ServiceType,
  IWalletService,
  EventType,
} from '@elizaos/core';
import type { IAgentRuntime } from '@elizaos/core';
import { SolanaChainService } from './solanaChainService';

export class SolanaWalletService extends IWalletService {
  static override readonly serviceType = ServiceType.WALLET;

  private keypair!: Keypair;
  private chainService!: SolanaChainService;

  public readonly capabilityDescription =
    'Manages a Solana wallet — SOL and SPL token balances, transfers, and transaction signing.';

  static async start(runtime: IAgentRuntime): Promise<SolanaWalletService> {
    const svc = new SolanaWalletService(runtime);
    await svc.initialize();
    return svc;
  }

  private async initialize(): Promise<void> {
    // ── Key loading ──────────────────────────────────────────────────────────
    const privateKeyBase58 =
      this.runtime.getSetting('SOLANA_PRIVATE_KEY') ??
      process.env.SOLANA_PRIVATE_KEY;

    if (!privateKeyBase58) {
      throw new Error(
        '[SolanaWalletService] SOLANA_PRIVATE_KEY not set in character.settings.secrets or environment.'
      );
    }

    const secretKey = bs58.decode(privateKeyBase58);
    this.keypair = Keypair.fromSecretKey(secretKey);

    // ── Chain service ────────────────────────────────────────────────────────
    this.chainService = await SolanaChainService.start(this.runtime) as SolanaChainService;
  }

  // ─── IWalletService implementation ────────────────────────────────────────

  getChainDescriptor(): ChainDescriptor {
    return this.chainService.getChainDescriptor();
  }

  async getAddress(_index = 0): Promise<string> {
    return this.keypair.publicKey.toBase58();
  }

  async getNativeBalance(owner?: string): Promise<number> {
    const pubkey = owner ? new PublicKey(owner) : this.keypair.publicKey;
    const lamports = await this.chainService.getConnection().getBalance(pubkey);
    return lamports / LAMPORTS_PER_SOL;
  }

  async getTokenBalance(tokenAddress: string, owner?: string): Promise<TokenBalance | null> {
    try {
      const connection = this.chainService.getConnection();
      const ownerPubkey = owner ? new PublicKey(owner) : this.keypair.publicKey;
      const mintPubkey = new PublicKey(tokenAddress);

      const mintInfo = await getMint(connection, mintPubkey);
      const tokenAccounts = await connection.getTokenAccountsByOwner(ownerPubkey, {
        programId: TOKEN_PROGRAM_ID,
      });

      for (const { pubkey: tokenAccountPubkey } of tokenAccounts.value) {
        const accountInfo = await getAccount(connection, tokenAccountPubkey);
        if (accountInfo.mint.toBase58() === tokenAddress) {
          const rawBalance = accountInfo.amount.toString();
          const decimals = mintInfo.decimals;
          const uiAmount = Number(rawBalance) / Math.pow(10, decimals);
          return {
            address: tokenAddress,
            balance: rawBalance,
            decimals,
            uiAmount,
          };
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  async getBalances(owner?: string): Promise<TokenBalance[]> {
    const connection = this.chainService.getConnection();
    const ownerPubkey = owner ? new PublicKey(owner) : this.keypair.publicKey;
    const balances: TokenBalance[] = [];

    // Native SOL
    const lamports = await connection.getBalance(ownerPubkey);
    balances.push({
      address: 'native',
      balance: lamports.toString(),
      decimals: 9,
      uiAmount: lamports / LAMPORTS_PER_SOL,
      symbol: 'SOL',
      name: 'Solana',
    });

    // SPL tokens
    const tokenAccounts = await connection.getParsedTokenAccountsByOwner(ownerPubkey, {
      programId: TOKEN_PROGRAM_ID,
    });

    for (const { account } of tokenAccounts.value) {
      const info = account.data.parsed?.info;
      if (!info) continue;
      const tokenAmount = info.tokenAmount;
      if (Number(tokenAmount.amount) === 0) continue;
      balances.push({
        address: info.mint as string,
        balance: tokenAmount.amount as string,
        decimals: tokenAmount.decimals as number,
        uiAmount: tokenAmount.uiAmount as number,
      });
    }

    return balances;
  }

  async getPortfolio(owner?: string): Promise<WalletPortfolio> {
    const balances = await this.getBalances(owner);
    const chainId = this.getChainDescriptor().chainId;

    // Fetch USD prices from Jupiter price API (free, no key required)
    const nonNativeAddresses = balances
      .filter((b) => b.address !== 'native')
      .map((b) => b.address);

    const priceMap: Record<string, number> = {};

    try {
      // Jupiter price API v2
      const allAddresses = ['So11111111111111111111111111111111111111112', ...nonNativeAddresses];
      const priceRes = await fetch(
        `https://api.jup.ag/price/v2?ids=${allAddresses.join(',')}`
      );
      if (priceRes.ok) {
        const priceJson = (await priceRes.json()) as { data: Record<string, { price: string }> };
        for (const [addr, d] of Object.entries(priceJson.data ?? {})) {
          priceMap[addr] = parseFloat(d.price ?? '0');
        }
      }
    } catch {
      // Price fetch failure is non-fatal — portfolio still shows balances
    }

    const assets: WalletAsset[] = balances.map((b) => {
      const priceKey =
        b.address === 'native'
          ? 'So11111111111111111111111111111111111111112'
          : b.address;
      const priceUsd = priceMap[priceKey] ?? 0;
      const valueUsd = (b.uiAmount ?? 0) * priceUsd;
      return { ...b, chain: chainId, priceUsd, valueUsd };
    });

    const totalValueUsd = assets.reduce((sum, a) => sum + (a.valueUsd ?? 0), 0);

    return {
      totalValueUsd,
      assets,
      snapshotAt: new Date().toISOString(),
    };
  }

  // ─── Transaction methods ───────────────────────────────────────────────────

  async signAndSend(tx: ChainTransaction): Promise<ChainOperationResult> {
    try {
      const connection = this.chainService.getConnection();
      const txBuffer = Buffer.from(tx.data, 'base64');

      // Support both legacy and versioned transactions
      let txHash: string;
      try {
        const versionedTx = VersionedTransaction.deserialize(txBuffer);
        versionedTx.sign([this.keypair]);
        txHash = await connection.sendTransaction(versionedTx, {
          skipPreflight: false,
          maxRetries: 3,
        });
      } catch {
        // Fallback to legacy transaction
        const legacyTx = Transaction.from(txBuffer);
        txHash = await sendAndConfirmTransaction(connection, legacyTx, [this.keypair], {
          commitment: 'confirmed',
        });
      }

      // Emit submission event
      await this.runtime.emitEvent(EventType.TRANSACTION_SUBMITTED, {
        runtime: this.runtime,
        source: 'plugin-solana',
        chainId: tx.chainId,
        txHash,
        result: { success: true, txHash },
        description: tx.description,
        signerAddress: this.keypair.publicKey.toBase58(),
      });

      // Wait for confirmation
      const receipt = await this.chainService.waitForConfirmation(txHash);

      const eventType = receipt.success
        ? EventType.TRANSACTION_CONFIRMED
        : EventType.TRANSACTION_FAILED;

      await this.runtime.emitEvent(eventType, {
        runtime: this.runtime,
        source: 'plugin-solana',
        chainId: tx.chainId,
        txHash,
        result: { success: receipt.success, txHash, receipt },
        description: tx.description,
        signerAddress: this.keypair.publicKey.toBase58(),
      });

      return { success: receipt.success, txHash, receipt };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      await this.runtime.emitEvent(EventType.TRANSACTION_FAILED, {
        runtime: this.runtime,
        source: 'plugin-solana',
        chainId: tx.chainId,
        txHash: '',
        result: { success: false, error },
        description: tx.description,
      });
      return { success: false, error };
    }
  }

  async transferNative(to: string, amount: string): Promise<ChainOperationResult> {
    try {
      const connection = this.chainService.getConnection();
      const lamports = Math.round(parseFloat(amount) * LAMPORTS_PER_SOL);

      const tx = new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: this.keypair.publicKey,
          toPubkey: new PublicKey(to),
          lamports,
        })
      );

      const txHash = await sendAndConfirmTransaction(connection, tx, [this.keypair], {
        commitment: 'confirmed',
      });

      await this.runtime.emitEvent(EventType.TRANSFER_EXECUTED, {
        runtime: this.runtime,
        source: 'plugin-solana',
        chainId: this.getChainDescriptor().chainId,
        txHash,
        result: { success: true, txHash },
        tokenAddress: 'native',
        tokenSymbol: 'SOL',
        amount,
        fromAddress: this.keypair.publicKey.toBase58(),
        toAddress: to,
      });

      const receipt = await this.chainService.waitForConfirmation(txHash);
      return { success: true, txHash, receipt };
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
      const connection = this.chainService.getConnection();
      const mintPubkey = new PublicKey(tokenAddress);
      const toPubkey = new PublicKey(to);

      const mintInfo = await getMint(connection, mintPubkey);
      const rawAmount = BigInt(Math.round(parseFloat(amount) * Math.pow(10, mintInfo.decimals)));

      // Ensure sender ATA exists
      const senderAta = await getOrCreateAssociatedTokenAccount(
        connection,
        this.keypair,
        mintPubkey,
        this.keypair.publicKey
      );

      // Ensure recipient ATA exists
      const recipientAta = await getOrCreateAssociatedTokenAccount(
        connection,
        this.keypair,
        mintPubkey,
        toPubkey
      );

      const tx = new Transaction().add(
        createTransferInstruction(
          senderAta.address,
          recipientAta.address,
          this.keypair.publicKey,
          rawAmount
        )
      );

      const txHash = await sendAndConfirmTransaction(connection, tx, [this.keypair], {
        commitment: 'confirmed',
      });

      await this.runtime.emitEvent(EventType.TRANSFER_EXECUTED, {
        runtime: this.runtime,
        source: 'plugin-solana',
        chainId: this.getChainDescriptor().chainId,
        txHash,
        result: { success: true, txHash },
        tokenAddress,
        amount,
        fromAddress: this.keypair.publicKey.toBase58(),
        toAddress: to,
      });

      const receipt = await this.chainService.waitForConfirmation(txHash);
      return { success: true, txHash, receipt };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Returns the raw Keypair for internal plugin use (e.g., Jupiter swap signing) */
  getKeypair(): Keypair {
    return this.keypair;
  }

  async stop(): Promise<void> {
    await this.chainService.stop();
  }
}
