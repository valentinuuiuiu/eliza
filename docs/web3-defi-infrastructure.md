# ElizaOS Web3 DeFi Infrastructure

> Autonomous, multi-chain DeFi agents built on the ElizaOS framework.

---

## Overview

This document describes the Web3/DeFi infrastructure added to ElizaOS 1.0.0 — a complete, layered system that turns any Eliza agent into an autonomous on-chain operator across every major blockchain ecosystem.

**The core idea:** agents don't just *talk* about DeFi — they *execute* it. Swaps, transfers, liquidity management, and portfolio tracking happen on-chain, autonomously, with built-in risk controls.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                            ElizaOS Agent Runtime                            │
│                                                                             │
│   ┌─────────────────────────────────────────────────────────────────────┐   │
│   │                      plugin-defi (chain-agnostic)                   │   │
│   │                                                                     │   │
│   │  Actions              Providers             Evaluators              │   │
│   │  ┌─────────────┐    ┌──────────────┐    ┌──────────────────┐       │   │
│   │  │ SWAP_TOKENS │    │WALLET_CONTEXT│    │ DEFI_RISK_       │       │   │
│   │  │ SEND_TOKEN  │    │MARKET_CONTEXT│    │   EVALUATOR      │       │   │
│   │  │CHECK_BALANCE│    └──────────────┘    │ DEFI_TX_HISTORY  │       │   │
│   │  │GET_TOKEN_   │                        └──────────────────┘       │   │
│   │  │   PRICE     │                                                   │   │
│   │  └─────────────┘                                                   │   │
│   └───────────────────────────┬─────────────────────────────────────────┘   │
│                               │ resolves services                           │
│              ┌────────────────┼────────────────┐                            │
│              ▼                ▼                ▼                            │
│   ┌──────────────────┐ ┌────────────────┐ ┌──────────────────┐             │
│   │  plugin-solana   │ │  plugin-evm    │ │  plugin-cosmos*  │             │
│   │                  │ │                │ │                  │             │
│   │ SolanaChainSvc   │ │ EvmWalletSvc   │ │  CosmosWalletSvc │             │
│   │ SolanaWalletSvc  │ │ OneInchSwapSvc │ │  OsmosisSwapSvc  │             │
│   │ JupiterSwapSvc   │ │                │ │                  │             │
│   │                  │ │ Chains:        │ │ Chains:          │             │
│   │ Chain: Solana    │ │ • Ethereum     │ │ • Cosmos Hub     │             │
│   │ Swaps: Jupiter   │ │ • Base         │ │ • Osmosis        │             │
│   │ Tokens: SPL      │ │ • Arbitrum     │ │ * planned        │             │
│   └────────┬─────────┘ │ • Optimism     │ └──────────────────┘             │
│            │           │ • Polygon      │                                   │
│            ▼           │ • BSC          │                                   │
│    ┌───────────────┐   │ • Avalanche    │                                   │
│    │  @solana/     │   └───────┬────────┘                                   │
│    │  web3.js      │          │                                             │
│    │  @solana/     │          ▼                                             │
│    │  spl-token    │   ┌──────────────┐                                     │
│    │  Jupiter API  │   │ viem         │                                     │
│    └───────────────┘   │ 1inch API v6 │                                     │
│                        └──────────────┘                                     │
├─────────────────────────────────────────────────────────────────────────────┤
│                        @elizaos/core (abstractions)                         │
│                                                                             │
│   IChainService   IWalletService   ISwapService   ILpService               │
│   ChainId         ChainTransaction SwapQuote      TransactionReceipt        │
│   Web3 EventTypes  WalletPortfolio  SwapParams    ChainOperationResult      │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Core Abstractions (`@elizaos/core`)

### New Types in `packages/core/src/types/chain.ts`

```typescript
// Chain identity
enum ChainId {
  SOLANA = 'solana:mainnet',
  ETHEREUM = 'evm:1',
  BASE = 'evm:8453',
  ARBITRUM = 'evm:42161',
  // ... 7 chains total
}

// Chain-agnostic transaction
interface ChainTransaction {
  chainId: ChainId | string;
  data: string;         // base64/hex — chain-specific serialisation
  description?: string;
}

// Unified receipt
interface TransactionReceipt {
  chainId: string;
  txHash: string;
  blockNumber?: number;
  success: boolean;
  fee?: string;
  explorerUrl?: string;
}
```

### Service Interfaces

| Interface | ServiceType | Purpose |
|-----------|-------------|---------|
| `IChainService` | `chain` | RPC connectivity, block info, fee estimation |
| `IWalletService` | `wallet` | Key management, balances, signing, transfers |
| `ISwapService` | `swap` | DEX aggregator quotes and execution |
| `ILpService` | `lp_pool` | Liquidity pool add/remove (existing) |
| `ITokenDataService` | `token_data` | Token market data (existing) |

### New Web3 Events

```typescript
enum EventType {
  TRANSACTION_SUBMITTED = 'TRANSACTION_SUBMITTED',
  TRANSACTION_CONFIRMED = 'TRANSACTION_CONFIRMED',
  TRANSACTION_FAILED    = 'TRANSACTION_FAILED',
  SWAP_EXECUTED         = 'SWAP_EXECUTED',
  TRANSFER_EXECUTED     = 'TRANSFER_EXECUTED',
  LIQUIDITY_ADDED       = 'LIQUIDITY_ADDED',
  LIQUIDITY_REMOVED     = 'LIQUIDITY_REMOVED',
  BALANCE_CHANGED       = 'BALANCE_CHANGED',
  PRICE_ALERT           = 'PRICE_ALERT',
  RISK_FLAGGED          = 'RISK_FLAGGED',
}
```

---

## Plugin: `@elizaos/plugin-solana`

### Services

| Service | Purpose |
|---------|---------|
| `SolanaChainService` | Solana RPC via `@solana/web3.js` |
| `SolanaWalletService` | SOL + SPL token wallet management |
| `JupiterSwapService` | Token swaps via Jupiter Aggregator |

### Configuration

```json
{
  "plugins": ["@elizaos/plugin-solana"],
  "settings": {
    "secrets": {
      "SOLANA_PRIVATE_KEY": "base58-encoded-private-key"
    },
    "SOLANA_NETWORK": "mainnet-beta",
    "SOLANA_RPC_URL": "https://your-rpc-endpoint.com",
    "SOLANA_SLIPPAGE_BPS": "50"
  }
}
```

### Jupiter Swap Flow

```
Agent calls SWAP_TOKENS action
         │
         ▼
JupiterSwapService.getQuote()
  GET /v6/quote?inputMint=...&outputMint=...&amount=...
         │
         ▼
  Route: SOL → (Orca) → USDC
  Price impact: 0.12%
  Expected out: 152.34 USDC
         │
         ▼
JupiterSwapService.executeSwap()
  POST /v6/swap  → serialised VersionedTransaction (base64)
         │
         ▼
SolanaWalletService.signAndSend()
  sign with keypair → sendTransaction → waitForConfirmation
         │
         ▼
Event: SWAP_EXECUTED emitted
Memory: TX record stored by txHistoryEvaluator
```

---

## Plugin: `@elizaos/plugin-evm`

### Services

| Service | Purpose |
|---------|---------|
| `EvmWalletService` | Multi-chain EVM wallet via `viem` |
| `OneInchSwapService` | Token swaps via 1inch Aggregation Protocol v6 |

### Supported Chains

| Chain | ChainId | Native | 1inch Router |
|-------|---------|--------|-------------|
| Ethereum | `evm:1` | ETH | 0x1111...A65 |
| Base | `evm:8453` | ETH | 0x1111...A65 |
| Arbitrum One | `evm:42161` | ETH | 0x1111...A65 |
| Optimism | `evm:10` | ETH | 0x1111...A65 |
| Polygon | `evm:137` | MATIC | 0x1111...A65 |
| BNB Chain | `evm:56` | BNB | 0x1111...A65 |
| Avalanche C | `evm:43114` | AVAX | 0x1111...A65 |

### Configuration

```json
{
  "plugins": ["@elizaos/plugin-evm"],
  "settings": {
    "secrets": {
      "EVM_PRIVATE_KEY": "0x-prefixed-hex-private-key",
      "ONEINCH_API_KEY": "your-1inch-portal-api-key"
    },
    "EVM_CHAIN_ID": "evm:8453",
    "EVM_SLIPPAGE_BPS": "100"
  }
}
```

### Adding a New EVM Chain

```typescript
// packages/plugin-evm/src/config/chains.ts
EVM_CHAIN_CONFIGS['evm:999'] = {
  chainId: 'evm:999',
  evmChainId: 999,
  family: 'evm',
  name: 'My New Chain',
  nativeCurrency: { symbol: 'TOKEN', decimals: 18, address: NATIVE_TOKEN_ADDRESS },
  rpcUrl: 'https://rpc.mynewchain.com',
  explorerUrl: 'https://explorer.mynewchain.com',
  wrappedNativeAddress: '0x...',
  oneInchRouterAddress: '0x111111125421cA6dc452d289314280a0f8842A65',
};
```

---

## Plugin: `@elizaos/plugin-defi`

Chain-agnostic DeFi capabilities. **Always load after chain plugins.**

### Actions

#### `SWAP_TOKENS`
Autonomous token swap via best-route DEX aggregator.

```
User: "Swap 1 SOL for USDC"
Agent:
  1. LLM extracts: inputToken=native, outputToken=USDC, amount=1
  2. Pre-flight: balance check (must have ≥1 SOL)
  3. getQuote() → Jupiter/1inch route
  4. Safety check: price impact ≤5% (configurable)
  5. executeSwap() → sign + broadcast
  6. Response: tx hash + explorer link
```

#### `SEND_TOKEN`
Transfer native currency or any token to a recipient.

```
User: "Send 50 USDC to 0xd8dA6BF..."
Agent:
  1. LLM extracts: token=USDC, amount=50, recipient=0xd8...
  2. Validates: address format, positive amount
  3. Balance check: must have ≥50 USDC
  4. transferToken() → sign + broadcast
  5. Response: confirmation + explorer link
```

#### `CHECK_BALANCE`
Portfolio snapshot with USD valuations.

```
User: "What's my wallet balance?"
Agent: Full portfolio table with prices and USD values.
```

#### `GET_TOKEN_PRICE`
Real-time price data with 24h change and volume.

```
User: "What is the price of SOL?"
Agent: SOL: $148.23 (▲ +3.4% 24h), Vol: $2.1B, MCap: $68B
```

### Providers

#### `WALLET_CONTEXT`
Injected into every agent turn — gives the LLM awareness of balances without calling CHECK_BALANCE.

```
## Active Wallet
- Chain: Solana (SVM)
- Address: 7xKXtg...gAsU
- Total Portfolio Value: $1,234.56

### Balances:
- SOL: 8.312560 (~$1,183.50)
- USDC: 51.060000 (~$51.06)
```

#### `MARKET_CONTEXT`
Live prices for top tokens injected into every agent turn.

```
## Live Market Prices
- SOL: $142.30 (▲ 2.14% 24h)
- ETH: $3,241.00 (▼ 0.82% 24h)
- BTC: $68,450.00 (▲ 1.23% 24h)
```

### Evaluators

#### `DEFI_RISK_EVALUATOR`
Post-action risk analysis. Flags:
- High price impact (>5%)
- Rapid transaction frequency (>20/hour)
- Transaction failures
- Emits `RISK_FLAGGED` event for high/critical risk

#### `DEFI_TX_HISTORY`
Persists structured transaction records to agent memory for:
- PnL tracking
- Audit trail
- LLM context in future conversations

---

## Transaction Flow (End-to-End)

```
User Message: "Swap 1 SOL for USDC with max 1% slippage"
                │
                ▼
        ┌───────────────┐
        │  Agent Runtime │
        │   (LLM turn)   │
        └───────┬───────┘
                │ validates actions
                ▼
        ┌───────────────┐
        │  SWAP_TOKENS  │ ← action selected by LLM
        │    validate() │ ← checks wallet+swap services exist
        └───────┬───────┘
                │
                ▼ handler()
        ┌───────────────────────────┐
        │  1. Extract intent (LLM)  │
        │  2. Balance check         │
        │  3. Get quote (Jupiter)   │
        │  4. Price impact check    │
        │  5. Execute swap          │
        └───────────┬───────────────┘
                    │
          ┌─────────┴──────────┐
          │                    │
          ▼                    ▼
  ┌──────────────┐    ┌────────────────┐
  │  SUCCESS     │    │   FAILURE      │
  │              │    │                │
  │ Emit:        │    │ Emit:          │
  │ SWAP_EXECUTED│    │ TX_FAILED      │
  │              │    │                │
  │ Evaluators:  │    │ Risk eval:     │
  │ txHistory +  │    │ failure logged │
  │ riskEval     │    └────────────────┘
  └──────────────┘
```

---

## Key Management & Security

### Key Storage
Keys are stored in `character.settings.secrets` (encrypted at rest by ElizaOS):

```json
{
  "settings": {
    "secrets": {
      "SOLANA_PRIVATE_KEY": "...",
      "EVM_PRIVATE_KEY": "0x...",
      "COSMOS_MNEMONIC": "word1 word2 ... word12"
    }
  }
}
```

### TEE Support
For production deployments, keys can be loaded from TEE via `ServiceType.TEE`. The chain plugins check for TEE service availability before falling back to plaintext secrets.

### Autonomous Execution Safeguards
1. **Price impact limit** — swaps abort if price impact > 5% (configurable via `DEFI_MAX_PRICE_IMPACT_BPS`)
2. **Balance pre-flight** — all actions verify sufficient balance before submitting transactions
3. **Quote expiry** — swap quotes expire in 30–60s; stale quotes are rejected
4. **Risk evaluator** — post-action risk scoring with event emission
5. **Transaction frequency limit** — `DEFI_RISK_EVALUATOR` flags >20 txs/hour

---

## Adding a New Chain (Checklist)

To add, e.g., Sui or Cosmos:

1. **Add `ChainId` entry** in `packages/core/src/types/chain.ts`
2. **Create `packages/plugin-<chain>/`** with:
   - `src/services/<Chain>WalletService.ts` — implements `IWalletService`
   - `src/services/<Chain>SwapService.ts` — implements `ISwapService`
   - `src/index.ts` — exports plugin descriptor
   - `package.json`
3. **Register services** in the plugin's `services` array
4. The existing `plugin-defi` actions/providers/evaluators work automatically

---

## Planned: `plugin-cosmos`

```
Chain: Cosmos Hub, Osmosis, Sei, Injective, Celestia
Wallet: CosmJS (bip39 mnemonic → secp256k1)
Swaps: Osmosis AMM via CosmWasm messages
Tokens: IBC-enabled CW-20 tokens
Status: Planned for v1.1
```

## Planned: `plugin-sui`

```
Chain: Sui mainnet
Wallet: @mysten/sui.js (Ed25519 keypair)
Swaps: Cetus Protocol / Turbos Finance
Tokens: Sui Move objects (Coins)
Status: Planned for v1.1
```

---

## Quick Start

### Solana DeFi Agent

```typescript
// character.ts
import { type Character } from '@elizaos/core';

export const solanaDefiAgent: Character = {
  name: 'DefiBot',
  plugins: [
    '@elizaos/plugin-bootstrap',
    '@elizaos/plugin-solana',
    '@elizaos/plugin-defi',
  ],
  settings: {
    secrets: {
      SOLANA_PRIVATE_KEY: process.env.SOLANA_PRIVATE_KEY!,
    },
    SOLANA_NETWORK: 'mainnet-beta',
    SOLANA_SLIPPAGE_BPS: '50',
  },
  system: `You are an autonomous DeFi agent on Solana.
You can check balances, swap tokens via Jupiter, and send SOL/SPL tokens.
Always check price impact before executing swaps.
Never execute a swap with price impact above 5%.`,
};
```

### Multi-chain EVM Agent

```typescript
export const evmDefiAgent: Character = {
  name: 'EVMBot',
  plugins: [
    '@elizaos/plugin-bootstrap',
    '@elizaos/plugin-evm',
    '@elizaos/plugin-defi',
  ],
  settings: {
    secrets: {
      EVM_PRIVATE_KEY: process.env.EVM_PRIVATE_KEY!,
      ONEINCH_API_KEY: process.env.ONEINCH_API_KEY!,
    },
    EVM_CHAIN_ID: 'evm:8453', // Base
    EVM_SLIPPAGE_BPS: '100',
  },
  system: `You are an autonomous DeFi agent on Base (Ethereum L2).
You can check balances, swap tokens via 1inch, and send ETH/ERC-20 tokens.`,
};
```

---

## File Structure

```
packages/
├── core/
│   └── src/types/
│       ├── chain.ts          ← NEW: IChainService, IWalletService, ISwapService
│       ├── service.ts        ← UPDATED: ServiceType.CHAIN, ServiceType.SWAP
│       └── events.ts         ← UPDATED: 10 new Web3 event types
│
├── plugin-solana/            ← NEW
│   └── src/
│       ├── services/
│       │   ├── solanaChainService.ts
│       │   ├── solanaWalletService.ts
│       │   └── jupiterSwapService.ts
│       └── index.ts
│
├── plugin-evm/               ← NEW
│   └── src/
│       ├── config/chains.ts
│       ├── services/
│       │   ├── evmWalletService.ts
│       │   └── oneInchSwapService.ts
│       └── index.ts
│
└── plugin-defi/              ← NEW
    └── src/
        ├── actions/
        │   ├── checkBalance.ts
        │   ├── sendToken.ts
        │   ├── swapTokens.ts
        │   └── getTokenPrice.ts
        ├── providers/
        │   ├── walletProvider.ts
        │   └── marketProvider.ts
        ├── evaluators/
        │   ├── riskEvaluator.ts
        │   └── txHistoryEvaluator.ts
        ├── utils/chainUtils.ts
        └── index.ts
```
