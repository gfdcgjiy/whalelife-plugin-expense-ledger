/*! 小账房 expense-ledger · 模型工具注册。
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

import type { Context } from "whalelife";
import { ExpenseError, type ExpenseStore } from "./model.ts";

function errorResult(error: unknown) {
  if (error instanceof ExpenseError) return { ok: false, error: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) };
  return { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) };
}

function yuan(cents: number): string { return (cents / 100).toFixed(2); }

export function registerTools(ctx: Context, store: ExpenseStore): void {
  ctx.tools.register({
    name: "expense_add",
    description: "在「小账房」记一笔支出或收入。金额单位是元（最多两位小数）；日期不填默认今天。只记本地账，不连接支付、银行或任何账号。重复支出（如订阅）可传 recurring 和可选的 nextChargeDate。",
    danger: "safe",
    schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["expense", "income"], description: "expense 支出 / income 收入，默认 expense" },
        amount: { type: "number", description: "金额（元），必须大于 0，最多两位小数" },
        date: { type: "string", description: "发生日期 YYYY-MM-DD，默认今天" },
        category: { type: "string", maxLength: 30, description: "分类，如餐饮、交通、学习、工资；省略为「其他」" },
        note: { type: "string", maxLength: 500, description: "备注，可省略" },
        tags: { type: "array", items: { type: "string", maxLength: 24 }, maxItems: 10, description: "可选标签" },
        recurring: { type: "string", enum: ["none", "weekly", "monthly", "yearly"], description: "订阅/固定收支周期，仅支出支持；默认 none" },
        nextChargeDate: { type: "string", description: "下一次扣费日期 YYYY-MM-DD，仅 recurring 非 none 时有效；省略按周期自动推算" },
      },
      required: ["amount"],
      additionalProperties: false,
    },
    async run(args: any) {
      try {
        const item = await store.addEntry(args ?? {});
        return { ok: true, item };
      } catch (error) { return errorResult(error); }
    },
  });

  ctx.tools.register({
    name: "expense_list",
    description: "查「小账房」的账目，可按关键词、收支类型、分类、标签、月份（YYYY-MM）或日期范围筛选，同时返回当前筛选结果的收入、支出和结余合计（单位分）。需要按分类汇总、预算进度或订阅到期时用 expense_summary。",
    danger: "safe",
    schema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 120, description: "关键词，空格分隔多个词" },
        type: { type: "string", enum: ["all", "expense", "income"], description: "收支类型，默认 all" },
        category: { type: "string", maxLength: 30, description: "分类筛选" },
        tag: { type: "string", maxLength: 24, description: "标签筛选" },
        month: { type: "string", description: "月份 YYYY-MM" },
        from: { type: "string", description: "起始日期 YYYY-MM-DD" },
        to: { type: "string", description: "结束日期 YYYY-MM-DD" },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "最多返回条数，默认 50" },
        offset: { type: "integer", minimum: 0, maximum: 100000, description: "分页偏移，默认 0" },
      },
      additionalProperties: false,
    },
    async run(args: any) {
      try {
        const r = await store.listEntries(args ?? {});
        return { ok: true, total: r.total, count: r.items.length, sum: r.sum, categories: r.categories, items: r.items };
      } catch (error) { return errorResult(error); }
    },
  });

  ctx.tools.register({
    name: "expense_summary",
    description: "查看「小账房」某个月的收支汇总、分类支出、预算进度和即将到期的订阅扣费。month 省略为当前月；金额字段单位是分，回复给用户时请换算成元。",
    danger: "safe",
    schema: {
      type: "object",
      properties: {
        month: { type: "string", description: "月份 YYYY-MM，默认当前月" },
        today: { type: "string", description: "可选今天日期 YYYY-MM-DD，用于订阅到期计算" },
        upcomingDays: { type: "integer", minimum: 1, maximum: 365, description: "查看未来多少天内的订阅扣费，默认 30" },
      },
      additionalProperties: false,
    },
    async run(args: any) {
      try {
        const r = await store.summary(args?.month, { today: args?.today, upcomingDays: args?.upcomingDays });
        return {
          ok: true, ...r,
          display: {
            income: yuan(r.incomeCents), expense: yuan(r.expenseCents), balance: yuan(r.balanceCents),
            byCategory: r.byCategory.map((c) => ({ ...c, amount: yuan(c.cents), budget: c.budgetCents === null ? null : yuan(c.budgetCents), remaining: c.remainingCents === null ? null : yuan(c.remainingCents) })),
            upcoming: r.upcoming.map((u) => ({ ...u, amount: yuan(u.amountCents) })),
          },
        };
      } catch (error) { return errorResult(error); }
    },
  });

  ctx.tools.register({
    name: "expense_update",
    description: "修改「小账房」里的一笔账，可改类型、金额、日期、分类、备注、标签、订阅周期或下次扣费日期。只传需要改的字段。",
    danger: "safe",
    schema: {
      type: "object",
      properties: {
        id: { type: "string", description: "账目 id" },
        type: { type: "string", enum: ["expense", "income"] },
        amount: { type: "number", description: "新的金额（元）" },
        date: { type: "string", description: "新的日期 YYYY-MM-DD" },
        category: { type: "string", maxLength: 30 },
        note: { type: "string", maxLength: 500 },
        tags: { type: "array", items: { type: "string", maxLength: 24 }, maxItems: 10 },
        recurring: { type: "string", enum: ["none", "weekly", "monthly", "yearly"] },
        nextChargeDate: { type: "string", description: "新的下次扣费日期 YYYY-MM-DD；传空字符串可清除" },
      },
      required: ["id"],
      additionalProperties: false,
    },
    async run(args: any) {
      try {
        if (!args || typeof args.id !== "string") throw new ExpenseError("invalid", "缺少账目 id。");
        const patch = { ...args }; delete patch.id;
        const item = await store.updateEntry(args.id, patch);
        return { ok: true, item };
      } catch (error) { return errorResult(error); }
    },
  });

  ctx.tools.register({
    name: "expense_remove",
    description: "从「小账房」永久删除一笔账。只有用户明确要求删除后才可调用，必须传 confirm:true，以工具回执为准。",
    danger: "ask",
    schema: {
      type: "object",
      properties: { id: { type: "string" }, confirm: { type: "boolean", description: "必须为 true" } },
      required: ["id", "confirm"],
      additionalProperties: false,
    },
    async run(args: any) {
      try {
        if (!args || typeof args.id !== "string") throw new ExpenseError("invalid", "缺少账目 id。");
        return { ok: true, ...(await store.removeEntry(args.id, args.confirm === true)) };
      } catch (error) { return errorResult(error); }
    },
  });

  ctx.tools.register({
    name: "expense_budget_set",
    description: "为「小账房」的某个分类设置每月预算（单位元），或传 0 取消该分类预算。分类名要和记账时使用的分类一致。",
    danger: "safe",
    schema: {
      type: "object",
      properties: {
        category: { type: "string", maxLength: 30, description: "分类名" },
        monthlyAmount: { type: "number", description: "每月预算（元），0 表示取消预算" },
      },
      required: ["category", "monthlyAmount"],
      additionalProperties: false,
    },
    async run(args: any) {
      try {
        if (!args) throw new ExpenseError("invalid", "缺少参数。");
        const r = await store.setBudget(args.category, args.monthlyAmount);
        const budgets: Record<string, number> = Object.fromEntries(Object.entries(r.budgets).map(([k, v]) => [k, Number(yuan(v))]));
        return { ok: true, category: r.category, monthlyAmount: r.monthlyCents === null ? 0 : Number(yuan(r.monthlyCents)), budgets };
      } catch (error) { return errorResult(error); }
    },
  });

  ctx.tools.register({
    name: "expense_split_add",
    description: "在「小账房」记一笔 AA 分账：谁付的钱、有哪些参与者、总共多少元。系统按参与者平均分摊（分币误差依次分给前几位），并返回当前所有人的应收应付余额（正数表示别人还欠他，负数表示他该付）。",
    danger: "safe",
    schema: {
      type: "object",
      properties: {
        title: { type: "string", maxLength: 100, description: "这笔分账的名称，如「火锅」「班费」" },
        total: { type: "number", description: "总金额（元）" },
        payer: { type: "string", maxLength: 30, description: "先垫付的人" },
        participants: { type: "array", items: { type: "string", maxLength: 30 }, maxItems: 20, description: "参与者（含付款人也可，会自动补上付款人）" },
        date: { type: "string", description: "日期 YYYY-MM-DD，默认今天" },
        note: { type: "string", maxLength: 500, description: "可选备注" },
      },
      required: ["total", "payer", "participants"],
      additionalProperties: false,
    },
    async run(args: any) {
      try {
        const r = await store.addSplit(args ?? {});
        return { ok: true, split: r.split, balances: r.balances.map((b) => ({ person: b.person, netCents: b.netCents, net: yuan(b.netCents) })) };
      } catch (error) { return errorResult(error); }
    },
  });

  ctx.tools.register({
    name: "expense_split_list",
    description: "查看「小账房」里的 AA 分账记录、结算记录和每个人的当前净余额（正数表示应收，负数表示应付，单位分；同时给出元字符串）。",
    danger: "safe",
    schema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      try {
        const r = await store.splitOverview();
        return { ok: true, splits: r.splits, settlements: r.settlements, balances: r.balances.map((b) => ({ ...b, net: yuan(b.netCents) })) };
      } catch (error) { return errorResult(error); }
    },
  });

  ctx.tools.register({
    name: "expense_split_settle",
    description: "在「小账房」记一笔 AA 分账的线下结算：from 向 to 付了多少元，用于冲减余额。只记账，不发起真实转账或支付。",
    danger: "safe",
    schema: {
      type: "object",
      properties: {
        from: { type: "string", maxLength: 30, description: "付钱的一方" },
        to: { type: "string", maxLength: 30, description: "收钱的一方" },
        amount: { type: "number", description: "结算金额（元）" },
        date: { type: "string", description: "结算日期 YYYY-MM-DD，默认今天" },
        note: { type: "string", maxLength: 500, description: "可选备注" },
      },
      required: ["from", "to", "amount"],
      additionalProperties: false,
    },
    async run(args: any) {
      try {
        const r = await store.addSettlement(args ?? {});
        return { ok: true, settlement: r.settlement, balances: r.balances.map((b) => ({ ...b, net: yuan(b.netCents) })) };
      } catch (error) { return errorResult(error); }
    },
  });
}