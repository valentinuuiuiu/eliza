/**
 * @file sendToken.ts
 * @description SEND_TOKEN action — autonomous on-chain token/native transfer.
 *
 * The agent extracts recipient address, token, and amount from the message context,
 * validates balances, and executes the transfer without human confirmation.
 *
 * Examples:
 *   "Send 0.1 SOL to 7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"
 *   "Transfer 50 USDC to 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
 *   "Send 1 ETH to vitalik.eth"
 */

import {
  type Action,
  type HandlerCallback,
  type IAgentRuntime,
  type Memory,
  type State,
  ModelType,
} from '@elizaos/core';
import { getWalletService, isPlausibleAddress, truncateAddress } from '../utils/chainUtils';

interface SendTokenParams {
  recipient: string;
  tokenAddress: string; // 'native' or contract address
  tokenSymbol: string;
  amount: string;
}

const EXTRACT_PROMPT = `Extract the transfer details from the user's message.
Return a JSON object with:
  - recipient: destination wallet address (string)
  - tokenAddress: token contract address or "native" for the chain's native currency (string)
  - tokenSymbol: token symbol like SOL, ETH, USDC (string)
  - amount: transfer amount as a decimal string (string)

If any field cannot be confidently determined, set it to null.

User message: "{{message}}"
Chain: {{chain}}

Respond ONLY with a valid JSON object.`;

export const sendTokenAction: Action = {
  name: 'SEND_TOKEN',
  description:
    'Transfers native currency (SOL, ETH, MATIC, etc.) or any SPL/ERC-20 token to a wallet address autonomously.',

  similes: [
    'TRANSFER_TOKEN',
    'SEND_CRYPTO',
    'TRANSFER_CRYPTO',
    'SEND_FUNDS',
    'TRANSFER_FUNDS',
    'SEND_ETH',
    'SEND_SOL',
    'SEND_USDC',
  ],

  examples: [
    [
      { user: 'user', content: { text: 'Send 0.5 SOL to 7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU' } },
      {
        user: 'agent',
        content: {
          text: 'Initiating transfer of 0.5 SOL...',
          action: 'SEND_TOKEN',
        },
      },
    ],
    [
      { user: 'user', content: { text: 'Transfer 100 USDC to 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' } },
      {
        user: 'agent',
        content: {
          text: 'Processing USDC transfer...',
          action: 'SEND_TOKEN',
        },
      },
    ],
  ],

  validate: async (runtime: IAgentRuntime, _message: Memory): Promise<boolean> => {
    try {
      getWalletService(runtime);
      return true;
    } catch {
      return false;
    }
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State,
    _options: Record<string, unknown>,
    callback: HandlerCallback
  ): Promise<void> => {
    try {
      const wallet = getWalletService(runtime);
      const chain = wallet.getChainDescriptor();

      // ── Extract intent via LLM ─────────────────────────────────────────────
      const extractPrompt = EXTRACT_PROMPT
        .replace('{{message}}', message.content.text ?? '')
        .replace('{{chain}}', chain.name);

      const raw = await runtime.useModel(ModelType.TEXT_SMALL, { prompt: extractPrompt });

      let params: SendTokenParams;
      try {
        // Strip any markdown code fences
        const cleaned = (raw as string).replace(/```json|```/g, '').trim();
        params = JSON.parse(cleaned) as SendTokenParams;
      } catch {
        await callback({
          text: 'Could not parse transfer details from your message. Please specify: recipient address, token symbol, and amount.',
          thought: 'Failed to extract send parameters from message.',
        });
        return;
      }

      // ── Validation ────────────────────────────────────────────────────────
      if (!params.recipient || !isPlausibleAddress(params.recipient)) {
        await callback({
          text: `Invalid recipient address: "${params.recipient}". Please provide a valid ${chain.family.toUpperCase()} address.`,
          thought: 'Recipient address validation failed.',
        });
        return;
      }

      if (!params.amount || isNaN(parseFloat(params.amount)) || parseFloat(params.amount) <= 0) {
        await callback({
          text: `Invalid amount: "${params.amount}". Please specify a positive number.`,
          thought: 'Amount validation failed.',
        });
        return;
      }

      // ── Pre-flight balance check ───────────────────────────────────────────
      const senderAddress = await wallet.getAddress();
      const isNative = params.tokenAddress === 'native' || !params.tokenAddress;

      if (isNative) {
        const nativeBal = await wallet.getNativeBalance();
        if (nativeBal < parseFloat(params.amount)) {
          await callback({
            text: `Insufficient ${chain.nativeCurrency.symbol} balance. Available: ${nativeBal.toFixed(6)}, Required: ${params.amount}`,
            thought: 'Insufficient native balance, aborting transfer.',
          });
          return;
        }
      } else {
        const tokenBal = await wallet.getTokenBalance(params.tokenAddress);
        const available = tokenBal?.uiAmount ?? 0;
        if (available < parseFloat(params.amount)) {
          await callback({
            text: `Insufficient ${params.tokenSymbol} balance. Available: ${available}, Required: ${params.amount}`,
            thought: 'Insufficient token balance, aborting transfer.',
          });
          return;
        }
      }

      // ── Acknowledge and execute ────────────────────────────────────────────
      await callback({
        text: `Sending ${params.amount} ${params.tokenSymbol || chain.nativeCurrency.symbol} to ${truncateAddress(params.recipient)}...`,
        thought: `Initiating transfer of ${params.amount} ${params.tokenSymbol} to ${params.recipient} on ${chain.name}.`,
      });

      const result = isNative
        ? await wallet.transferNative(params.recipient, params.amount)
        : await wallet.transferToken(params.tokenAddress, params.recipient, params.amount);

      if (result.success) {
        const explorerUrl = result.receipt?.explorerUrl
          ? `\n🔍 [View on explorer](${result.receipt.explorerUrl})`
          : '';

        await callback({
          text: [
            `✅ **Transfer complete!**`,
            `- Sent: **${params.amount} ${params.tokenSymbol || chain.nativeCurrency.symbol}**`,
            `- From: \`${truncateAddress(senderAddress)}\``,
            `- To: \`${truncateAddress(params.recipient)}\``,
            `- TX: \`${result.txHash}\``,
            explorerUrl,
          ].join('\n'),
          thought: `Transfer succeeded. TX hash: ${result.txHash}`,
        });
      } else {
        await callback({
          text: `❌ Transfer failed: ${result.error}`,
          thought: `Transfer failed with error: ${result.error}`,
        });
      }
    } catch (err) {
      await callback({
        text: `Transfer error: ${err instanceof Error ? err.message : String(err)}`,
        thought: 'Unhandled error during token transfer.',
      });
    }
  },
};
