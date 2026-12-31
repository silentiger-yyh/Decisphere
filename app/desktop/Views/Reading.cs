using System;
using System.Windows.Controls;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private async Task ReviewBatch(J models, string group)
        {
            var label = group == "held" ? "管理批量授权" : group == "resume" ? "恢复理解任务" : "理解已有资料";
            var size = Pick(new[] { "20", "100", "1000", "5000" }, "20");
            var summary = Copy("");
            var usage = Copy("", 14, Dark);
            var examples = Copy("");
            var mode = models.S("mode");
            var provider = models.S("provider");
            var auth = Check("我已核对范围，同意本次提交并承担可能产生的用量");
            var content = V(
                Below(Text(context.Obj("current").S("name") + "   /   " + provider, 16, Dark, true)),
                Below(Copy(group == "unread"
                               ? "只选还没有逐份理解结果且没有任务的有效正文，跳过重复正文。不会开启自动理解。"
                           : group == "held" ? "仅处理等待批量授权的资料。"
                                             : "仅恢复暂停或失败的任务。")),
                Field("本轮最多处理的份数", size), Below(summary), Below(Box(usage, Pale, 14, 10, Clear)),
                Below(examples),
                Below(Copy("将发送正文、标题、资料日期、城市、相关对象和指标名。禁读资料会被排除。请先在资料" +
                           "库检查隐私和敏感内容。")),
                auth);
            J scope = null;
            Func<Task> refresh = async () =>
            {
                scope = null;
                size.IsEnabled = false;
                auth.IsChecked = false;
                auth.IsEnabled = false;
                summary.Text = "正在核对...";
                usage.Text = "";
                examples.Text = "";
                try
                {
                    scope = await session.Read(
                        "readingPreview", new { group = group, limit = Int32.Parse(size.Text), mode = mode });
                    summary.Text = scope.S("summary");
                    usage.Text = scope.S("note");
                    examples.Text = scope.N("count") > 0
                                        ? "本轮标题节选\n" + String.Join("\n", scope.Strings("titles"))
                                        : "";
                    auth.IsEnabled = scope.N("count") > 0 && models.B("ready");
                }
                catch (Exception ex)
                {
                    summary.Text = Friendly(ex);
                }
                finally
                {
                    size.IsEnabled = true;
                }
            };
            await refresh();
            size.SelectionChanged += async delegate
            {
                await System.Windows.Threading.Dispatcher.Yield();
                await refresh();
            };
            bool submitted = await Form(
                label, content, "确认加入队列",
                async () =>
                {
                    if (!models.B("ready"))
                        throw new NoticeException("请先连接可用模型。");
                    if (scope == null || scope.N("count") == 0 || auth.IsChecked != true)
                        throw new NoticeException("请先检查可提交的份数并确认授权。");
                    await session.Apply("readBatch", new { group = group, limit = Int32.Parse(size.Text),
                                                           mode = mode, ticket = scope.S("ticket") });
                },
                640, 720, models.B("ready") ? "可在设置中暂停任务。" : "模型尚未就绪。只预览，不发送。");
            if (submitted)
                await Reload("已确认本轮范围。请查看理解任务。", "settings");
        }
        private async Task RemoveSpace()
        {
            var current = context.Obj("current");
            var name = Input();
            var body = V(Below(Text("删除「" + current.S("name") + "」", 16, Dark, true)),
                         Below(Copy("将移除该空间的全部资料、家庭规则、历史版本、模型任务和语义索引。此操作无" +
                                        "法撤销，建议先导出备份。",
                                    14, Rust)),
                         Below(Copy("服务   " + (session.Remote ? session.Endpoint.Url : "本机服务") +
                                    "   ·   " + current.S("city") + "   ·   版本 " + current.S("rev"))),
                         Field("完整输入空间名以确认删除", name));
            if (await Form("永久删除当前空间", body, "永久删除",
                           async () =>
                           { await session.Apply("remove", new { name = name.Text }); },
                           565, 423))
            {
                ClearNavigation();
                await Reload("该空间已删除。", "board");
            }
        }
    }
}
