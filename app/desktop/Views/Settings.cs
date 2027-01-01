using System;
using System.IO;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Threading.Tasks;
using Microsoft.Win32;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private FrameworkElement Settings(J d)
        {
            var research = d.Obj("research");
            var host = d.B("hosted");
            var profiles =
                V(Heading("语言模型", host ? null : Btn("添加 API 或 CLI", () => AddModel(d), "", "add"),
                          host ? "由服务器管理入口和密钥。可选择已配置的连接。"
                               : "可接入 DeepSeek、通义千问、WorkBuddy、兼容 API 和自定义 CLI。"));
            foreach (var row in d.Rows("profiles"))
            {
                var p = row;
                bool active = d.S("selected") == p.S("id");
                var name = V(Below(Text(p.S("name"), 14, Dark, true), 5),
                             Text(p.S("model") + "   ·   " + p.S("description"), 12, Muted));
                var controls = H();
                if (p.S("id") != "codex")
                {
                    controls.Children.Add(
                        Btn("测试",
                            async () =>
                            {
                                if (Confirm("仅提交一条虚构房源资料，可能消耗服务额度。继续测试吗？"))
                                    await Changed("testModel", new { id = p.S("id") });
                            },
                            "link"));
                    if (!active && !host)
                        controls.Children.Add(Btn("移除",
                                                  async () =>
                                                  {
                                                      if (Confirm("将此连接和保存的凭据从本机后端移除？"))
                                                          await Changed("removeModel", new { id = p.S("id") });
                                                  },
                                                  "quiet"));
                }
                if (active)
                    controls.Children.Add(Badge("使用中", "jade"));
                else
                    controls.Children.Add(Btn(
                        "切换",
                        () => Changed("selectModel", new { id = p.S("id"), previous = d.S("selected") }), ""));
                profiles.Children.Add(Rule());
                profiles.Children.Add(MarginOf(Col("* a", RightGap(name), controls), 0, 12, 0, 12));
            }
            profiles.Children.Add(MarginOf(
                Copy(d.S("connection") + "   ·   " + d.S("detail"), 12, d.B("ready") ? Accent : Rust), 0, 8));
            Func<string, Task> consent = async kind =>
            {
                if (!d.B("ready"))
                    throw new NoticeException("请先连接可用模型。");
                if (!Confirm("允许将当前空间新加入的资料正文、标题、城市和相关对象与指标名发送给 " +
                             d.S("provider") + "？可能包含私人信息并使用额度。批量和长文会再次确认。"))
                    return;
                await Changed("queue", new { action = kind, mode = d.S("mode") });
            };
            var q = V(Heading("授权范围", null, "逐份理解和跨资料研判分别授权。开关只影响当前空间。"));
            q.Children.Add(Col("* a",
                               V(Below(Text("自动理解新资料", 14, Dark, true), 5),
                                 Copy("提取对象、观测、证据关系和指标。", 12)),
                               d.B("enabled")
                                   ? Btn("关闭理解", () => Changed("queue", new { action = "disable" }))
                                   : Btn("开启理解", () => consent("enable"), "main")));
            q.Children.Add(MarginOf(Rule(), 0, 15, 0, 15));
            var auto = research.S("auto") != "";
            q.Children.Add(
                Col("* a",
                    V(Below(Text("收集后跨资料研判", 14, Dark, true), 5),
                      Copy("每轮收集后自动推进一批。大批量通读和交叉复核可另行授权。", 12)),
                    Btn(auto ? "关闭研判" : "开启研判",
                        async () =>
                        {
                            if (!auto && (!d.B("enabled") || d.S("authorized") != d.S("mode")))
                                throw new NoticeException("请先为当前模型开启新资料理解。");
                            if (!auto &&
                                !Confirm("允许在收集完成后向 " + d.S("provider") +
                                         (" 发送家庭目标、城市、观测与最多 42 " +
                                          "段有效摘录？自动研判每次最多一批、9,800 字正文，可能产生费用。")))
                                return;
                            await Changed("research", new { action = auto ? "off" : "on", mode = d.S("mode") });
                        })));
            q.Children.Add(MarginOf(Copy(research.S("message"), 12), 0, 13));
            q.Children.Add(
                MarginOf(H(RightGap(Btn("分批研判", Research, "link", "spark")),
                           Btn("停止本轮", () => Changed("research", new { action = "stop" }), "quiet")),
                         0, 8));
            var jobs = V(
                Heading("理解任务", Btn("刷新", () => Navigate("settings"), "link", "refresh"), d.S("usage")));
            if (d.B("active"))
                jobs.Children.Add(Below(Btn("暂停当前队列", () => Changed("queue", new { action = "pause" }))));
            if (!d.Rows("queue").Any())
                jobs.Children.Add(Copy("当前没有待处理的语言模型任务。", 12));
            jobs.Children.Add(Below(Btn("理解已有资料", () => ReviewBatch(d, "unread"), "link", "spark")));
            if (d.N("resumable") > 0)
                jobs.Children.Add(Below(Btn("批量恢复暂停或失败的任务", () => ReviewBatch(d, "resume"))));
            if (d.B("pendingConsent"))
                jobs.Children.Add(Below(Btn("管理批量授权", () => ReviewBatch(d, "held"))));
            foreach (var job in d.Rows("queue").Take(6))
            {
                var j = job;
                var title = V(Below(Text(j.S("title"), 13, Dark, true), 4),
                              Text(j.S("state") + "   ·   " + j.S("message"), 12, Muted));
                var retry = j.S("state") == "待授权" ? "release" : "retry";
                var action =
                    j.S("state") == "完成" || j.S("state") == "理解中" || j.S("state") == "排队"
                        ? null
                        : Btn("继续",
                              async () =>
                              {
                                  if (!Confirm("确认将这份资料发送到已选模型并使用相应额度？"))
                                      return;
                                  await Changed("queue", new { action = retry, ids = new[] { j.S("doc") },
                                                               mode = d.S("mode") });
                              },
                              "link");
                jobs.Children.Add(Rule());
                jobs.Children.Add(MarginOf(Col("* a", RightGap(title), action), 0, 12, 0, 12));
            }
            var mem = pulse.Obj("memory");
            var backend =
                V(Heading("分析服务", Btn("切换", ConnectionDialog, "link", "server")),
                  Below(Text(session.Remote ? session.Endpoint.Url : "本机独立运行", 14, Dark, true), 7),
                  Below(Copy("中文语义索引  ·  BGE Small\n" + pulse.S("text"), 13)));
            if (mem.S("error") != "")
                backend.Children.Add(V(Below(Copy(mem.S("error"), 12, Rust)),
                                       Btn("重试索引", () => Changed("retryMemory", new {}))));
            var data = V(Heading("空间与备份", Btn("切换", SpaceDialog, "link")),
                         Below(Copy("备份包含原文、附件和历史版本。模型密钥和授权不随备份导出。请妥善保存。")),
                         Below(Btn("导出空间备份", Backup), 9), Btn("从备份恢复副本", RestoreBackup));
            if (context.Rows("spaces").Count() > 1)
                data.Children.Add(MarginOf(Btn("删除当前空间", RemoveSpace, "quiet"), 0, 12));
            return Col("1.65* *", RightGap(V(Below(Box(profiles), 15), Below(Box(q), 15), Box(jobs)), 17),
                       V(Below(Box(backend), 15), Box(data)));
        }
        private bool ChoosePrivateDestination(SaveFileDialog dialog)
        {
            dialog.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
            if (dialog.ShowDialog(Front) != true)
                return false;
            if (!Endpoint.InsideRepository(Path.GetDirectoryName(dialog.FileName)))
                return true;
            Toast("为保护个人资料，请重新选择 Git 工作区外的目录。未保存文件。");
            return false;
        }
        private async Task Backup()
        {
            var dialog = new SaveFileDialog { FileName = "择境备份-" + pulse.S("date") + ".decisphere",
                                              Filter = "择境备份|*.decisphere", OverwritePrompt = true };
            if (!ChoosePrivateDestination(dialog))
                return;
            var d = await session.Read("backup");
            await Task.Run(
                () => Endpoint.SavePrivateBytes(dialog.FileName, Convert.FromBase64String(d.S("body"))));
            Toast("已保存备份。");
        }
        private async Task RestoreBackup()
        {
            var dialog = new OpenFileDialog { Filter = "择境备份|*.decisphere;*.zip" };
            if (dialog.ShowDialog(Front) != true)
                return;
            if (session.Remote && !Confirm("将此备份上传至当前远程服务并恢复为新空间？"))
                return;
            var body = await Task.Run(() => Convert.ToBase64String(File.ReadAllBytes(dialog.FileName)));
            ClearNavigation();
            await Changed("import", new { body = body }, "board");
        }
        private async Task AddModel(J data)
        {
            var presets = data.Rows("presets").ToList();
            var kind = Choices(presets, "deepseek", "", "name", "kind");
            var name = Input();
            var model = Input();
            var address = Input();
            var path = Input();
            var args = Input("", 90);
            var secret = new PasswordBox { Padding = Pad(10, 8), BorderBrush = Ink(Line) };
            var format = Pick(new[] { "json_object", "json_schema", "prompt" });
            var quiet = Check("请求关闭服务端思考输出（支持时生效）");
            var cliArgs =
                Field("启动参数 · 每行一项", args,
                      "通过标准输入读取任务，标准输出返回 JSON。不使用 shell。模型 ID 可写作 {model}。");
            var secretBlock =
                Field("API Key", secret, "只保存在当前后端主机的 Windows 用户下，不会作为启动参数传递。");
            var browse = Btn(
                "浏览", () =>
                        {
                            var open =
                                new OpenFileDialog { Filter = "本机 CLI|*.exe;*.js;*.mjs;*.cjs|所有文件|*.*" };
                            if (open.ShowDialog(Front) == true)
                                path.Text = open.FileName;
                            return Done();
                        });
            var command =
                V(Field("程序路径", Col("* a", RightGap(path), browse),
                        "仅使用受信任的 CLI。内置连接自动限制工具调用，自定义 CLI 的行为由程序自身决定。"),
                  cliArgs);
            var web = V(Field("兼容接口地址", address, "云端需使用 HTTPS。本机回环地址可使用 HTTP。"),
                        Field("输出格式", format), Below(quiet));
            var body = V(Col("* *", RightGap(Field("连接类型", kind)), Field("连接名称", name)),
                         Field("模型 ID", model), web, command, secretBlock);
            Action update = () =>
            {
                var p = presets.First(t => t.S("kind") == Selected(kind));
                name.Text = p.S("name");
                model.Text = p.S("model");
                address.Text = p.S("base");
                path.Text = p.S("path");
                format.SelectedItem = p.S("format");
                quiet.IsChecked = p.B("noThinking");
                args.Text = "";
                secret.Clear();
                web.Visibility = p.B("cli") ? Visibility.Collapsed : Visibility.Visible;
                command.Visibility = p.B("cli") ? Visibility.Visible : Visibility.Collapsed;
                secretBlock.Visibility =
                    !p.B("cli") || p.S("kind") == "dsh" ? Visibility.Visible : Visibility.Collapsed;
                cliArgs.Visibility = p.S("kind") == "cli" ? Visibility.Visible : Visibility.Collapsed;
            };
            kind.SelectionChanged += delegate
            {
                update();
            };
            update();
            await SaveForm(
                "添加模型连接", body, "保存连接", "addModel",
                () =>
                {
                    var spec =
                        new J { { "kind", Selected(kind) }, { "name", name.Text }, { "model", model.Text } };
                    if (command.Visibility == Visibility.Visible)
                    {
                        spec["path"] = path.Text;
                        spec["args"] =
                            args.Text.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                    }
                    else
                    {
                        spec["base"] = address.Text;
                        spec["format"] = format.Text;
                        spec["noThinking"] = quiet.IsChecked == true;
                    }
                    return new { spec = spec, secret = secret.Password };
                },
                630, 697, "添加后可先用虚构样本测试。");
        }
    }
}
