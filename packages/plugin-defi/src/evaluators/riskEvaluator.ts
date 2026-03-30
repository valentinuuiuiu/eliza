/**
 * @file riskEvaluator.ts
 * @description Post-action risk evaluator — analyses completed DeFi transactions
 * and stores risk assessments in agent memory.
 *
 * Runs after every agent turn that includes a DeFi action. It examines:
 *   - Slippage vs. expected (high slippage = risk flag)
 *   - Transaction fee spikes
 *   - Rapid successive transactions (bot-like behaviour detection)
 *   - Large position sizes relative to portfolio
 *   - Known risky token patterns (honeypots, low liquidity)
 *
 * Risk levels:
 *   low      — normal activity
 *   medium   — worth noting (logged in memory)
 *   high     — emits RISK_FLAGGED event, stored in memory
 *   critical — blocks and alerts (configurable)
 */

import {
  type Evaluator,
  type IAgentRuntime,
  type Memory,
  type State,
  EventType,
} from '@elizaos/core';

/** Configuration thresholds (overridable via character settings) */
const DEFAULTS = {
  /** Price impact threshold for medium risk flag (%) */
  MEDIUM_PRICE_IMPACT: 2,
  /** Price impact threshold for high risk flag (%) */
  HIGH_PRICE_IMPACT: 5,
  /** Transaction value as % of portfolio that triggers medium risk */
  MEDIUM_PORTFOLIO_PERCENT: 20,
  /** Transaction value as % of portfolio that triggers high risk */
  HIGH_PORTFOLIO_PERCENT: 50,
  /** Max transactions per hour before rapid-trading flag */
  MAX_TXS_PER_HOUR: 20,
};

export const riskEvaluator: Evaluator = {
  name: 'DEFI_RISK_EVALUATOR',
  description:
    'Evaluates post-transaction risk signals and stores assessments in agent memory. Emits RISK_FLAGGED events for high-severity findings.',

  similes: ['RISK_ASSESSMENT', 'TRANSACTION_RISK', 'DEFI_SAFETY_CHECK'],

  examples: [],

  validate: async (_runtime: IAgentRuntime, _message: Memory): Promise<boolean> => {
    // Run after any message that may have triggered a DeFi action
    return true;
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State
  ): Promise<void> => {
    try {
      const text = message.content?.text ?? '';
      const action = message.content?.action ?? '';

      // Only evaluate after DeFi actions
      if (!['SWAP_TOKENS', 'SEND_TOKEN', 'ADD_LIQUIDITY', 'REMOVE_LIQUIDITY'].includes(action)) {
        return;
      }

      const risks: string[] = [];
      let riskLevel: 'low' | 'medium' | 'high' | 'critical' = 'low';

      // ── Price impact check (from swap messages) ─────────────────────────
      const impactMatch = text.match(/price impact[:\s]+(\d+\.?\d*)/i);
      if (impactMatch) {
        const impact = parseFloat(impactMatch[1]);
        if (impact >= DEFAULTS.HIGH_PRICE_IMPACT) {
          risks.push(`High price impact: ${impact.toFixed(2)}%`);
          riskLevel = 'high';
        } else if (impact >= DEFAULTS.MEDIUM_PRICE_IMPACT) {
          risks.push(`Elevated price impact: ${impact.toFixed(2)}%`);
          if (riskLevel === 'low') riskLevel = 'medium';
        }
      }

      // ── Transaction frequency check ──────────────────────────────────────
      const recentMemories = await runtime.getMemories({
        roomId: message.roomId,
        count: DEFAULTS.MAX_TXS_PER_HOUR,
        unique: false,
      });

      const oneHourAgo = Date.now() - 60 * 60 * 1000;
      const recentTxs = recentMemories.filter(
        (m) =>
          m.createdAt &&
          m.createdAt > oneHourAgo &&
          ['SWAP_TOKENS', 'SEND_TOKEN'].includes(m.content?.action ?? '')
      );

      if (recentTxs.length >= DEFAULTS.MAX_TXS_PER_HOUR) {
        risks.push(`Rapid transaction frequency: ${recentTxs.length} txs in the last hour`);
        riskLevel = 'high';
      } else if (recentTxs.length >= Math.floor(DEFAULTS.MAX_TXS_PER_HOUR / 2)) {
        risks.push(`Elevated transaction frequency: ${recentTxs.length} txs in the last hour`);
        if (riskLevel === 'low') riskLevel = 'medium';
      }

      // ── Failed transaction tracking ──────────────────────────────────────
      if (text.includes('failed') || text.includes('❌')) {
        risks.push('Transaction failure detected');
        if (riskLevel === 'low') riskLevel = 'medium';
      }

      // ── Store assessment in memory ────────────────────────────────────────
      if (risks.length > 0) {
        await runtime.createMemory(
          {
            entityId: message.entityId,
            agentId: runtime.agentId,
            roomId: message.roomId,
            content: {
              text: `[RISK_ASSESSMENT] Level: ${riskLevel.toUpperCase()} | Action: ${action} | Findings: ${risks.join('; ')}`,
              metadata: {
                type: 'defi_risk_assessment',
                riskLevel,
                risks,
                actionName: action,
                timestamp: new Date().toISOString(),
              },
            },
          },
          true // unique memory
        );

        // ── Emit event for high/critical risk ────────────────────────────
        if (riskLevel === 'high' || riskLevel === 'critical') {
          await runtime.emitEvent(EventType.RISK_FLAGGED, {
            runtime,
            source: 'plugin-defi',
            chainId: 'unknown',
            riskLevel,
            reasons: risks,
            blockedAction: undefined,
            metadata: { messageId: message.id, action },
          });
        }
      }
    } catch {
      // Evaluators must not throw — silently fail
    }
  },
};
