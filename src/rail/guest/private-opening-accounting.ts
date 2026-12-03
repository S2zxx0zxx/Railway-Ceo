import { allAccountingTransactions, type inspectAccountingBook, type AccountingBook } from '../economy/accounting';

export const PRIVATE_STARTER_CASH_MINOR = '100000000'; // INR 10,00,000 in paise.

type OpeningView = Awaited<ReturnType<typeof inspectAccountingBook>>;

/** Check generated starter-v2 genesis before exposing a session. This does not inspect,
 * rewrite, or top up any persisted company, and does not change the serialized genesis. */
export function assertPrivateOpeningAccounting(input: {
  book: AccountingBook;
  view: OpeningView;
  starterTrainId: string;
  movementTrainIds: readonly string[];
  fleetTrainIds: readonly string[];
  trainCostMinor: string;
  energyCostMinor: bigint;
  routeFeeMinor: bigint;
}): void {
  const { book, view, starterTrainId, movementTrainIds, fleetTrainIds, trainCostMinor, energyCostMinor, routeFeeMinor } = input;
  const actions = allAccountingTransactions(book).map(tx => tx.action);
  const assets = actions.filter(action => action.type === 'acquire-asset');
  if (movementTrainIds.length !== 1 || movementTrainIds[0] !== starterTrainId ||
      fleetTrainIds.length !== 1 || fleetTrainIds[0] !== starterTrainId ||
      assets.length !== 1 || assets[0].trainId !== starterTrainId) {
    throw Error('Starter company must open with exactly one reconciled train.');
  }

  if (actions.some(action => action.atSimS !== 0 || !(
    action.type === 'acquire-asset' || action.type === 'buy-energy' || action.type === 'route-licence'
  ))) {
    throw Error('Starter company contains a non-opening accounting transaction.');
  }

  const cash = PRIVATE_STARTER_CASH_MINOR;
  const liquidity = view.liquidityView;
  const sheet = view.balanceSheet;
  if (book.startSimS !== 0 || liquidity.simTimeS !== 0 ||
      liquidity.cashMinor !== cash || liquidity.availableCashMinor !== cash ||
      liquidity.reservedCashMinor !== '0' || liquidity.totalDebtMinor !== '0') {
    throw Error('Starter company cash or opening debt did not reconcile.');
  }

  const cost = BigInt(trainCostMinor);
  const expectedAssets = BigInt(cash) + cost + energyCostMinor;
  const contribution = expectedAssets + routeFeeMinor;
  const balance = (id: OpeningView['balances'][number]['accountId']) =>
    BigInt(view.balances.find(row => row.accountId === id)?.debitBalanceMinor ?? '0');
  if (book.openingCashMinor !== String(contribution) ||
      sheet.cashMinor !== cash || sheet.trainCostMinor !== trainCostMinor ||
      sheet.netTrainAssetsMinor !== trainCostMinor || sheet.accumulatedDepreciationMinor !== '0' ||
      sheet.energyInventoryMinor !== String(energyCostMinor) ||
      balance('opening-equity') !== -contribution || balance('route-licence') !== routeFeeMinor ||
      balance('issued-equity') !== 0n || view.revenueMinor !== '0' ||
      sheet.totalLiabilitiesMinor !== '0' || sheet.totalAssetsMinor !== String(expectedAssets) ||
      sheet.equityMinor !== String(expectedAssets) || sheet.totalLiabilitiesAndEquityMinor !== sheet.totalAssetsMinor ||
      view.balances.reduce((total, row) => total + BigInt(row.debitBalanceMinor), 0n) !== 0n ||
      view.pending.assets !== 0 || view.pending.energyLots.length !== 0 ||
      (view.pending.routeFees?.length ?? 0) !== 0) {
    throw Error('Starter company assets, expenses or equity did not reconcile.');
  }
}
