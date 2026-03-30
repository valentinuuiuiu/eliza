/**
 * @file txHistoryEvaluator.ts
 * @description Stores structured DeFi transaction records in agent memory.
 *
 * After each successful DeFi transaction, this evaluator extracts the key details
 * and persists a structured memory entry. This enables:
 *   - Portfolio performance tracking over time
 *   - PnL calculation for the strategy evaluator
 *   - Audit trail for all on-chain activity
 *   - LLM context about past trades in future conversations
 */

import {
  type Evaluator,
  type IAgentRuntime,
  type Memory,
  type State,
} from '@elizaos/core';

interface TxRecord {
  type: 'swap' | 'transfer' | 'liquidity_add' | 'liquidity_remove';
  txHash?: string;
  chainId?: string;
  inputToken?: string;
  outputToken?: string;
  inputAmount?: string;
  outputAmount?: string;
  recipient?: string;
  timestamp: string;
  success: boolean;
}

/** Simple regex patterns to extract tx details from agent response text */
const TX_PATTERNS = {
  txHash: /TX:\s*`([^`]+)`/i,
  sentAmount: /Sent:\s*\*\*([^*]+)\*\*/i,
  swappedFrom: /Input:\s*\*\*([^*]+)\*\*/i,
  swappedTo: /Expected output:\s*\*\*([^*]+)\*\*/i,
};

export const txHistoryEvaluator: Evaluator = {
  name: 'DEFI_TX_HISTORY',
  description:
    'Persists structured DeFi transaction records to agent memory for PnL tracking and audit trail.',

  similes: ['TX_LOGGER', 'TRADE_HISTORY', 'TRANSACTION_MEMORY'],

  examples: [],

  validate: async (_runtime: IAgentRuntime, message: Memory): Promise<boolean> => {
    const action = message.content?.action ?? '';
    return ['SWAP_TOKENS', 'SEND_TOKEN', 'ADD_LIQUIDITY', 'REMOVE_LIQUIDITY'].includes(action);
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State
  ): Promise<void> => {
    try {
      const text = message.content?.text ?? '';
      const action = message.content?.action ?? '';

      // Only record successful transactions
      if (!text.includes('✅')) return;

      const txHashMatch = text.match(TX_PATTERNS.txHash);
      const txHash = txHashMatch?.[1];

      let record: TxRecord;

      if (action === 'SWAP_TOKENS') {
        const fromMatch = text.match(TX_PATTERNS.swappedFrom);
        const toMatch = text.match(TX_PATTERNS.swappedTo);
        record = {
          type: 'swap',
          txHash,
          inputAmount: fromMatch?.[1],
          outputAmount: toMatch?.[1],
          timestamp: new Date().toISOString(),
          success: true,
        };
      } else if (action === 'SEND_TOKEN') {
        const amountMatch = text.match(TX_PATTERNS.sentAmount);
        record = {
          type: 'transfer',
          txHash,
          inputAmount: amountMatch?.[1],
          timestamp: new Date().toISOString(),
          success: true,
        };
      } else {
        record = {
          type: action.includes('ADD') ? 'liquidity_add' : 'liquidity_remove',
          txHash,
          timestamp: new Date().toISOString(),
          success: true,
        };
      }

      await runtime.createMemory(
        {
          entityId: message.entityId,
          agentId: runtime.agentId,
          roomId: message.roomId,
          content: {
            text: `[TX_RECORD] ${record.type.toUpperCase()} | hash: ${txHash ?? 'unknown'} | ${new Date().toISOString()}`,
            metadata: {
              type: 'defi_tx_record',
              ...record,
            },
          },
        },
        true
      );
    } catch {
      // Evaluators must not throw
    }
  },
};
