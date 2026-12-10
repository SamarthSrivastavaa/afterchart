/**
 * The wallet behind the receipt flow.
 * PLACEHOLDER(T31): implement WalletPort with the template's Mobile Wallet Adapter code when
 * app/ exists (app-src/MERGE.md, "Wallet"): connect = the template's authorize/connect hook;
 * signMessage = MWA `signMessages`; signAndSendMemo = the template's memo flow (one Memo
 * instruction, fee payer = the connected account, the given blockhash) sent with
 * `signAndSendTransactions` on devnet. Until then every call fails, so nothing is signed
 * and no receipt is claimed.
 */
import type { WalletPort } from '../logic/receipt';

export class WalletNotWiredError extends Error {
  constructor() {
    super('wallet_not_wired');
    this.name = 'WalletNotWiredError';
  }
}

const notWired = async (): Promise<never> => {
  throw new WalletNotWiredError();
};

export const wallet: WalletPort = { connect: notWired, signMessage: notWired, signAndSendMemo: notWired };
