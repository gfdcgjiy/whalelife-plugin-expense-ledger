/*! 小账房 expense-ledger · 入口。
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

import type { Context } from "whalelife";
import { ExpenseStore, type ExpenseStorage } from "./lib/model.ts";
import { registerTools } from "./lib/tools.ts";
import { registerWeb } from "./lib/web.ts";

export async function apply(ctx: Context): Promise<void> {
  const storage: ExpenseStorage = {
    load: () => ctx.config.read<unknown>("expenses.json").catch(() => ({})),
    save: (data) => ctx.config.save("expenses.json", data),
  };
  const store = new ExpenseStore(storage);
  registerTools(ctx, store);
  registerWeb(ctx, store);
  ctx.logger.info("小账房已启用", { storage: "data/expenses.json" });
}