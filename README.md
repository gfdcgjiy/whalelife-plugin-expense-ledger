# 小账房 expense-ledger

本地个人记账：聊天记一笔、按月查账、分类预算、周期订阅到期提示，以及 AA 分账和线下结算记录。只记账，不连接支付、银行、账号或任何凭证；数据保存在 `data/expenses.json`。

## 功能

- 账目：支出/收入、金额（元，最多两位小数，内部按分保存避免浮点误差）、日期、分类、备注、标签。
- 周期支出：`weekly` / `monthly` / `yearly`，可指定下次扣费日期；汇总时把已过期的周期自动顺延到下一次，显示未来 N 天内（默认 30 天）的订阅扣费。
- 月度汇总：收入、支出、结余、各分类支出与预算进度（超支/剩余）、超预算分类数。
- 分类预算：按分类设置月预算，传 0 取消；最多 100 个分类预算。
- AA 分账：记录名称、总额、付款人和参与者，平均分摊（分币误差依次分给参与者列表前几位），余额为正表示应收、为负表示应付；可记录线下结算冲减余额，可删除分账。
- 导入导出 JSON：`merge` 去重合并、`replace` 整批替换；导入先整批校验，无效条目会整批拒绝。
- 网页控制台：响应式布局，表单/列表/余额均用 `textContent` 渲染，防止用户数据当 HTML 执行。

## 模型工具

| 工具 | 作用 |
| --- | --- |
| `expense_add` | 记一笔支出/收入（支持周期） |
| `expense_list` | 按关键词/类型/分类/标签/月份/日期范围查账并返回合计 |
| `expense_summary` | 月度收支、分类支出、预算进度、即将到期订阅 |
| `expense_update` / `expense_remove` | 修改 / 删除（删除需 `confirm:true`） |
| `expense_budget_set` | 设置或取消分类月预算 |
| `expense_split_add` / `expense_split_list` / `expense_split_settle` | AA 分账、余额、线下结算 |

模型工具的金额入参单位是元；汇总/列表返回的明细金额以分为单位，同时在 `display` 里给元字符串，回复用户时需按元表达。

## 网页接口

页面：`/plugins/expense-ledger/`。所有 API 仅接受 `POST` JSON：

- `/api/list`、`/api/summary`、`/api/save`（带 `id` 更新，否则新建）、`/api/delete`
- `/api/budget`
- `/api/split_list`、`/api/split_add`、`/api/split_delete`、`/api/settle`
- `/api/export`、`/api/import`（`{data, mode:"merge"|"replace"}`）

## 测试

```text
node --test tests/model.test.ts
```

覆盖：金额精度与校验、周期和下次扣费推算、筛选/分页/合计、月度汇总与预算超支、订阅顺延、更新/删除/预算取消、保存失败回滚、AA 分摊与分币误差、结算冲减、分账删除、并发串行落盘、导入导出与损坏数据归一化。

## 边界

- 只通过 WhaleLife 公开插件接口 `ctx.tools` / `ctx.web` / `ctx.config` 工作，不读写其他插件数据或核心记忆。
- 不自动扣款、不发起转账、不保存银行卡或账号信息；AA 结算只是本地记录。
- 单文件最多 20000 笔账、1000 笔分账、5000 条结算记录；导入大小上限 32MB。