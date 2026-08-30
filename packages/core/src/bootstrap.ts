/**
 * Installs the default module implementations.
 *
 * Imported for its side effect by `@vrbo/core`, so anything that imports the
 * package gets a working platform. To replace a module, call `registerModule`
 * after importing core — later registrations win.
 */

import { registerModule } from './modules/registry.ts';
import {
  depositPaymentScheduler,
  layeredRateResolver,
  percentageServiceFee,
  standardDiscountEngine,
  standardFeeEngine,
  standardTaxEngine,
} from './pricing/engines.ts';
import { relevanceRanking } from './search/ranking.ts';

let installed = false;

export function installDefaultModules(): void {
  if (installed) return;
  installed = true;
  registerModule('rate', layeredRateResolver);
  registerModule('discount', standardDiscountEngine);
  registerModule('fee', standardFeeEngine);
  registerModule('tax', standardTaxEngine);
  registerModule('serviceFee', percentageServiceFee);
  registerModule('paymentSchedule', depositPaymentScheduler);
  registerModule('ranking', relevanceRanking);
}

installDefaultModules();
