import test from "node:test";
import assert from "node:assert/strict";
import { ExpenseStore, ExpenseError, normalizeExpenseData, shiftDate, nextFutureDate, todayString } from "../lib/model.ts";

function memoryStore(initial: any = {}) {
  let data: any = structuredClone(initial);
  let saves = 0;
  let failNext = false;
  return {
    get data() { return data; },
    get saves() { return saves; },
    failOnce() { failNext = true; },
    storage: {
      load: async () => structuredClone(data),
      save: async (next: any) => {
        if (failNext) { failNext = false; throw new Error("disk full"); }
        await new Promise((r) => setTimeout(r, 1));
        data = structuredClone(next); saves++;
      },
    },
  };
}

test("记账：金额精度、日期、默认分类、周期订阅与非法输入", async () => {
  const mem = memoryStore();
  const store = new ExpenseStore(mem.storage);
  const now = new Date(2026, 11, 30, 12, 0).getTime();
  const lunch = await store.addEntry({ amount: "12.50", category: "餐饮", note: "<b>午饭</b>", tags: "外卖, 午餐, 外卖" }, { now });
  assert.match(lunch.id, /^ex_[a-f0-9]+$/);
  assert.equal(lunch.type, "expense");
  assert.equal(lunch.amountCents, 1250);
  assert.equal(lunch.date, "2026-12-30");
  assert.equal(lunch.category, "餐饮");
  assert.equal(lunch.note, "<b>午饭</b>");
  assert.deepEqual(lunch.tags, ["外卖", "午餐"]);
  assert.equal(lunch.recurring, "none");
  assert.equal(lunch.nextChargeDate, null);

  const sub = await store.addEntry({ amount: 25, date: "2026-12-05", category: "订阅", recurring: "monthly" }, { now });
  assert.equal(sub.amountCents, 2500);
  assert.equal(sub.nextChargeDate, "2027-01-05");
  const sub2 = await store.addEntry({ amount: 10, date: "2026-12-05", recurring: "yearly", nextChargeDate: "2027-12-05" }, { now });
  assert.equal(sub2.nextChargeDate, "2027-12-05");
  const income = await store.addEntry({ type: "income", amount: 1000.5, category: "工资", recurring: "monthly" }, { now });
  assert.equal(income.type, "income");
  assert.equal(income.amountCents, 100050);
  assert.equal(income.recurring, "none");
  assert.equal(income.nextChargeDate, null);

  for (const bad of [0, -3, "abc", "1.234", 0.001, ""]) {
    await assert.rejects(() => store.addEntry({ amount: bad }), (e: any) => e instanceof ExpenseError && e.code === "invalid");
  }
  await assert.rejects(() => store.addEntry({ amount: 1, date: "2026-02-30" }), /日期/);
  await assert.rejects(() => store.addEntry({ amount: 1, date: "2026-12-01", recurring: "daily" }), /周期/);
  await assert.rejects(() => store.addEntry({ amount: 1, date: "2026-12-01", recurring: "monthly", nextChargeDate: "bad" }), /下次扣费/);
});

test("查账：月份、类型、分类、标签、关键词、日期范围、合计与分页", async () => {
  const mem = memoryStore();
  const store = new ExpenseStore(mem.storage);
  const now = new Date(2026, 11, 30, 12, 0).getTime();
  const e1 = await store.addEntry({ amount: 12, date: "2026-12-01", category: "餐饮", note: "早餐豆浆", tags: ["早餐"] }, { now });
  await store.addEntry({ amount: 30, date: "2026-12-02", category: "交通", note: "地铁卡" }, { now });
  await store.addEntry({ type: "income", amount: 500, date: "2026-12-05", category: "工资" }, { now });
  await store.addEntry({ amount: 999, date: "2026-11-30", category: "餐饮" }, { now });
  const dec = await store.listEntries({ month: "2026-12" });
  assert.equal(dec.total, 3);
  assert.equal(dec.sum.incomeCents, 50000);
  assert.equal(dec.sum.expenseCents, 4200);
  assert.equal(dec.sum.balanceCents, 45800);
  assert.deepEqual(dec.categories, ["交通", "工资", "餐饮"]);
  assert.deepEqual((await store.listEntries({ month: "2026-12", type: "expense", category: "餐饮" })).items.map((x: any) => x.id), [e1.id]);
  assert.equal((await store.listEntries({ month: "2026-12", tag: "早餐" })).total, 1);
  assert.equal((await store.listEntries({ query: "地铁卡" })).total, 1);
  assert.equal((await store.listEntries({ from: "2026-12-01", to: "2026-12-02" })).total, 2);
  assert.equal((await store.listEntries({ to: "2026-11-30" })).total, 1);
  const page = await store.listEntries({ limit: 2, offset: 1 });
  assert.equal(page.items.length, 2);
  assert.equal(page.total, 4);
  assert.equal(page.items[0].date, "2026-12-02");
});

test("月度汇总：分类预算、超支与即将到期订阅顺延", async () => {
  const mem = memoryStore();
  const store = new ExpenseStore(mem.storage);
  const now = new Date(2026, 11, 30, 12, 0).getTime();
  await store.addEntry({ amount: 100, date: "2026-12-01", category: "餐饮" }, { now });
  await store.addEntry({ amount: 60.5, date: "2026-12-02", category: "餐饮" }, { now });
  await store.addEntry({ amount: 30, date: "2026-12-03", category: "交通" }, { now });
  await store.addEntry({ type: "income", amount: 1000, date: "2026-12-05", category: "工资" }, { now });
  await store.addEntry({ amount: 25, date: "2026-10-01", category: "订阅", recurring: "monthly", nextChargeDate: "2026-10-01" }, { now });
  await store.addEntry({ amount: 40, date: "2026-12-20", category: "订阅", recurring: "weekly", nextChargeDate: "2026-12-28" }, { now });
  await store.addEntry({ amount: 100, date: "2026-12-10", category: "学习", recurring: "yearly" }, { now });
  await store.setBudget("餐饮", 120);
  await store.setBudget("学习", 50);
  await store.setBudget("未花", 200);
  const s = await store.summary("2026-12", { today: "2026-12-30", upcomingDays: 30 });
  assert.equal(s.incomeCents, 100000);
  assert.equal(s.expenseCents, 10000 + 6050 + 3000 + 4000 + 10000);
  assert.equal(s.balanceCents, s.incomeCents - s.expenseCents);
  const food = s.byCategory.find((c: any) => c.category === "餐饮");
  assert.equal(food.cents, 16050); assert.equal(food.budgetCents, 12000); assert.equal(food.overBudget, true);
  assert.equal(food.remainingCents, -4050);
  const study = s.byCategory.find((c: any) => c.category === "学习");
  assert.equal(study.overBudget, true);
  const unused = s.byCategory.find((c: any) => c.category === "未花");
  assert.equal(unused.cents, 0); assert.equal(unused.overBudget, false); assert.equal(unused.remainingCents, 20000);
  assert.equal(s.overBudgetCount, 2);
  assert.equal(s.budgetTotalCents, 37000);
  assert.equal(s.budgetSpentCents, 16050 + 10000);
  // 10 月的月付订阅顺延到 2026-12-01？到 12-30 时已过，继续顺延到 2027-01-01（3 天后）
  const oldSub = s.upcoming.find((u: any) => u.amountCents === 2500);
  assert.equal(oldSub.nextDate, "2027-01-01"); assert.equal(oldSub.daysUntil, 2);
  const weekly = s.upcoming.find((u: any) => u.amountCents === 4000);
  assert.equal(weekly.nextDate, "2027-01-04");
  const yearly = await store.summary("2026-12", { today: "2026-12-30", upcomingDays: 400 });
  assert.equal(yearly.upcoming.find((u: any) => u.amountCents === 10000).nextDate, "2027-12-10");
  assert.ok(!s.upcoming.some((u: any) => u.nextDate > "2027-01-29"));
  assert.equal((await store.summary("2026-12", { today: "2026-12-30", upcomingDays: 1 })).upcoming.length, 0);
});

test("修改、删除、预算取消与保存失败回滚", async () => {
  const mem = memoryStore();
  const store = new ExpenseStore(mem.storage);
  const now = new Date(2026, 11, 30, 12, 0).getTime();
  const entry = await store.addEntry({ amount: 10, date: "2026-12-01", category: "餐饮" }, { now });
  const updated = await store.updateEntry(entry.id, { amount: 15.2, category: "学习", recurring: "monthly", date: "2026-12-10" }, { now });
  assert.equal(updated.amountCents, 1520);
  assert.equal(updated.category, "学习");
  assert.equal(updated.recurring, "monthly");
  assert.equal(updated.nextChargeDate, "2027-01-10");
  const income = await store.updateEntry(entry.id, { type: "income" }, { now });
  assert.equal(income.recurring, "none"); assert.equal(income.nextChargeDate, null);
  await assert.rejects(() => store.updateEntry("ex_missing", { amount: 1 }), (e: any) => e.code === "not_found");
  await assert.rejects(() => store.updateEntry(entry.id, { amount: -1 }), /金额/);
  const mem2 = mem.failOnce();
  await assert.rejects(() => store.updateEntry(entry.id, { category: "改坏了" }), /disk full/);
  assert.equal((await store.listEntries({})).items[0].category, "学习");
  await assert.rejects(() => store.removeEntry(entry.id, false), /确认/);
  await assert.rejects(() => store.removeEntry("ex_missing", true), (e: any) => e.code === "not_found");
  const removed = await store.removeEntry(entry.id, true);
  assert.equal(removed.remainingEntries, 0);
  const budget = await store.setBudget("餐饮", "300.50");
  assert.equal(budget.monthlyCents, 30050);
  const cancelled = await store.setBudget("餐饮", 0);
  assert.equal(cancelled.monthlyCents, null);
  assert.deepEqual(cancelled.budgets, {});
  await assert.rejects(() => store.setBudget("", 100), /分类/);
});

test("AA 分账：平均分摊、分币误差、结算冲减与删除恢复", async () => {
  const mem = memoryStore();
  const store = new ExpenseStore(mem.storage);
  const now = new Date(2026, 11, 30, 12, 0).getTime();
  const r1 = await store.addSplit({ title: "火锅", total: 100, payer: "我", participants: ["我", "阿明", "小红"], date: "2026-12-29" }, { now });
  // 10000 / 3 = 3333 余 1：我承担 3334，阿明 3333，小红 3333；我垫付 10000 → 应收 6666
  const bal1 = Object.fromEntries(r1.balances.map((b: any) => [b.person, b.netCents]));
  assert.deepEqual(bal1, { 我: 6666, 阿明: -3333, 小红: -3333 });
  const r2 = await store.addSplit({ title: "打车", total: 10, payer: "阿明", participants: ["阿明", "我"] }, { now });
  const bal2 = Object.fromEntries(r2.balances.map((b: any) => [b.person, b.netCents]));
  assert.equal(bal2["我"], 6666 - 500);
  assert.equal(bal2["阿明"], -3333 + 500);
  assert.equal(bal2["小红"], -3333);
  const settled = await store.addSettlement({ from: "小红", to: "我", amount: 33.33, date: "2026-12-30" }, { now });
  const bal3 = Object.fromEntries(settled.balances.map((b: any) => [b.person, b.netCents]));
  assert.equal(bal3["小红"] ?? 0, 0);
  assert.equal(bal3["我"], 6666 - 500 - 3333);
  await assert.rejects(() => store.addSplit({ total: 10, payer: "我", participants: ["我"] }), /至少需要两位/);
  await assert.rejects(() => store.addSplit({ total: -1, payer: "我", participants: ["我", "你"] }), /金额/);
  await assert.rejects(() => store.addSettlement({ from: "我", to: "我", amount: 1 }), /不能是同一/);
});

test("分账删除确认、并发串行与导入导出", async () => {
  const mem = memoryStore();
  const store = new ExpenseStore(mem.storage);
  const now = new Date(2026, 11, 30, 12, 0).getTime();
  const split = await store.addSplit({ total: 30, payer: "我", participants: ["我", "甲", "乙"] }, { now });
  await assert.rejects(async () => store.removeSplit(split.split.id, false), /确认/);
  const removed = await store.removeSplit(split.split.id, true);
  assert.equal(removed.splits.length, 0);
  assert.deepEqual(removed.balances, []);
  await Promise.all(Array.from({ length: 15 }, (_, i) => store.addEntry({ amount: 1 + i, category: "并发", date: "2026-12-30" }, { now })));
  assert.equal(mem.data.entries.length, 15);
  assert.equal(mem.data.revision, 17);
  const exported = await store.exportData();
  assert.equal(exported.format, "whalelife-expense-ledger");
  const merged = await store.importData(exported, "merge");
  assert.equal(merged.entries, 15);
  const replaced = await store.importData({ entries: [{ type: "expense", amountCents: 500, date: "2026-12-01", category: "餐饮" }], budgets: { 餐饮: 10000 }, splits: [], settlements: [] }, "replace");
  assert.equal(replaced.entries, 1);
  assert.equal(replaced.budgets, 1);
  await assert.rejects(() => store.importData({ entries: [{ amountCents: 100, date: "bad" }] }, "merge"), /无效账目/);
  assert.equal((await store.listEntries({})).total, 1);
  await assert.rejects(() => store.importData({ nope: 1 }, "merge"), /缺少账目列表/);
  const normalized = normalizeExpenseData({ revision: -1, budgets: { 餐饮: -5, 交通: 100 }, entries: [{ amountCents: 100, date: "2026-12-01", tags: 123 }, { amountCents: -1, date: "2026-12-01" }], splits: [{ totalCents: 100, date: "2026-12-01", payer: "a", participants: ["b"] }], settlements: [] });
  assert.equal(normalized.revision, 0);
  assert.equal(normalized.entries.length, 1);
  assert.deepEqual(normalized.entries[0].tags, []);
  assert.deepEqual(normalized.budgets, { 交通: 100 });
  assert.equal(normalized.splits[0].participants.includes("a"), true);
  assert.equal(shiftDate("2024-01-31", "monthly"), "2024-02-29");
  assert.equal(nextFutureDate("2024-01-31", "monthly", "2024-04-01"), "2024-04-29");
  assert.equal(todayString(new Date(2026, 11, 30, 23, 59).getTime()), "2026-12-30");
});