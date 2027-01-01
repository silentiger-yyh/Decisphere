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
        private async Task Source(string id, int version = 0, string quote = "", int start = -1)
        {
            var request = new J { { "id", id } };
            if (version > 0)
                request["rev"] = version;
            var d = await session.Read("source", request);
            bool old = d.B("edited");
            var body = V(Below(Text(d.S("title"), 18, Dark, true, true), 12),
                         Below(H(RightGap(Badge(d.S("nature"), "blue")), RightGap(Badge(d.S("check"), "jade")),
                                 RightGap(Badge(d.S("validity"), d.B("active") ? "grey" : "rust")),
                                 Text(d.S("date") + "    " + d.S("source"), 12, Muted)),
                               13));
            Window win = null;
            bool rerender = false;
            Func<Task> back = () =>
            {
                rerender = true;
                win.Close();
                return Done();
            };
            if (old)
                body.Children.Add(
                    Below(Note("历史版本 " + version + "  ·  此页只读，不会影响当前判断。", "gold")));
            if (d.S("url") != "")
                body.Children.Add(Below(Input(d.S("url"), 0, true), 10));
            var raw = Input(d.S("text"), d.S("text").Length > 280 ? 218 : 113, true);
            raw.IsInactiveSelectionHighlightEnabled = true;
            if (!String.IsNullOrEmpty(quote))
            {
                raw.Loaded += delegate
                {
                    var at = start >= 0 && start + quote.Length <= raw.Text.Length &&
                                     raw.Text.Substring(start, quote.Length) == quote
                                 ? start
                                 : raw.Text.IndexOf(quote, StringComparison.Ordinal);
                    if (at >= 0)
                    {
                        raw.Select(at, quote.Length);
                        var line = raw.GetLineIndexFromCharacterIndex(at);
                        if (line >= 0)
                            raw.ScrollToLine(line);
                    }
                };
            }
            body.Children.Add(Below(raw));
            var lineage = d.Obj("lineage");
            var origin =
                V(Below(Text(lineage.S("label") + "   ·   " + d.S("chain") + " 份资料", 13, Dark, true), 5),
                  Copy(lineage.S("note"), 12.5));
            if (lineage.S("warning") != "")
                origin.Children.Add(Copy(lineage.S("warning"), 12));
            foreach (var link in lineage.Rows("links"))
            {
                var sibling = link;
                var button = Btn(sibling.S("title"), () => Source(sibling.S("id"), version), "link", "doc");
                button.ToolTip = sibling.S("role");
                origin.Children.Add(button);
            }
            body.Children.Add(Below(Box(origin, Paper, 13, 10, Clear), 10));
            if (!old && d.B("active"))
                body.Children.Add(
                    Below(H(Btn("查找关联与相似段落", () => SourceRelations(id), "link", "mind")), 8));
            if (d.S("tags") != "")
                body.Children.Add(Below(Copy("标签   " + d.S("tags"))));
            if (d.S("targetNames") != "")
                body.Children.Add(Below(Copy("关联   " + d.S("targetNames"))));
            if (d.S("memo") != "")
                body.Children.Add(Below(Copy(d.S("memo"))));
            if (d.S("summary") != "")
                body.Children.Add(Below(Note("AI 摘要   " + d.S("summary"))));
            if (d.S("note") != "")
                body.Children.Add(Below(Note("停用原因   " + d.S("note"), "gold")));
            foreach (var file in d.Rows("files"))
            {
                var f = file;
                body.Children.Add(Below(
                    Btn("保存附件   " + f.S("name"),
                        async () =>
                        {
                            var target = new SaveFileDialog { FileName = Path.GetFileName(f.S("name")),
                                                              OverwritePrompt = true };
                            if (!ChoosePrivateDestination(target))
                                return;
                            var data = await session.Read("attachment", new { hash = f.S("hash") });
                            await Task.Run(() => Endpoint.SavePrivateBytes(
                                               target.FileName, Convert.FromBase64String(data.S("body"))));
                        },
                        "", "doc")));
            }
            body.Children.Add(MarginOf(Heading("观测与核实",
                                               old ? null
                                                   : Btn("补充观测",
                                                         async () =>
                                                         {
                                                             if (await Observation(d, null))
                                                                 await back();
                                                         },
                                                         "link", "add"),
                                               "可分别核实、修正和停用每一项。"),
                                       0, 10));
            if (!d.Rows("observations").Any())
                body.Children.Add(Below(Copy("暂无可直接量化的观测。原文仍可参与语义检索和线索发现。")));
            foreach (var c in d.Rows("observations"))
            {
                var v = c;
                var heading =
                    Col("* a a", Text(v.S("label") + "   " + v.S("value") + v.S("unit"), 14, Dark, true),
                        RightGap(Badge(v.S("status"), v.S("status") == "已核实" ? "jade" : "gold")),
                        old ? null
                            : Btn("核实或修正",
                                  async () =>
                                  {
                                      if (await Observation(d, v))
                                          await back();
                                  },
                                  "link"));
                var meta = Copy(
                    v.S("name") + "  ·  " + v.S("date") + "  ·  " + v.S("how") +
                        (v.S("conditionName") == "" ? "" : "  ·  仅当「" + v.S("conditionName") + "」兑现") +
                        (v.S("review") == "" ? "" : "  ·  " + v.S("review") + " 前复核"),
                    12);
                body.Children.Add(
                    Below(Box(V(Below(heading, 5), meta,
                                v.S("quote") == "" ? null : MarginOf(Copy(v.S("quote"), 13, Dark), 0, 6)),
                              Paper, 14, 8, Clear)));
            }
            if (d.Strings("effects").Any())
                body.Children.Add(Below(Note("涉及当前判断\n" + String.Join("\n", d.Strings("effects")))));
            if (!old && d.S("url").StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                body.Children.Add(MarginOf(Heading("来源跟踪"), 0, 11));
                body.Children.Add(
                    Below(Copy("开启后，服务运行期间每天核对一次公开网页。发现变化时保留新旧快照。")));
                body.Children.Add(
                    Below(H(RightGap(Btn(d.B("watch") ? "关闭自动检查" : "开启自动检查",
                                         async () =>
                                         {
                                             await Changed("watch", new { doc = id, feed = d.S("feed"),
                                                                          enabled = !d.B("watch") });
                                             await back();
                                         })),
                            d.S("feed") == "" ? null
                                              : Btn("现在检查", async () =>
                                                                {
                                                                    await Changed("checkPage",
                                                                                  new { id = d.S("feed") });
                                                                    await back();
                                                                }))));
            }
            if (!old && d.Rows("timeline").Skip(1).Any())
            {
                var editions = V();
                foreach (var r in d.Rows("timeline").Skip(1))
                {
                    var w = r;
                    editions.Children.Add(Btn("版本 " + w.S("rev") + "   " + w.S("action"),
                                              () => Source(id, w.N("rev")), "link"));
                }
                body.Children.Add(
                    new Expander { Header = "以前的版本", Content = editions, Foreground = Ink(Main) });
            }
            var actions =
                old ? null
                    : Col("a * a a",
                          Btn(d.B("active") ? "设为无效" : "恢复有效",
                              async () =>
                              {
                                  if (d.B("active") &&
                                      !Confirm("停止使用整份资料参与分析？原文和旧版本仍可查阅。"))
                                      return;
                                  await Changed("validity", new { id = id, active = !d.B("active") });
                                  await back();
                              },
                              d.B("active") ? "warn" : ""),
                          null,
                          d.B("localOnly")
                              ? RightGap(Text("已禁止模型读取", 12, Muted))
                              : (FrameworkElement)RightGap(Btn(
                                    "交给 AI 理解",
                                    async () =>
                                    {
                                        var model = await session.Read("models");
                                        if (!model.B("ready"))
                                            throw new NoticeException("请先在模型与设置中连接可用的语言模型。");
                                        if (!Confirm("将这份正文、城市、相关对象和指标名提交到 " +
                                                     model.S("provider") + "，可能使用额度。继续吗？"))
                                            return;
                                        await Changed("queue", new { action = "once", ids = new[] { id },
                                                                     mode = model.S("mode") });
                                        win.Close();
                                    },
                                    "quiet", "spark")),
                          Btn("编辑资料",
                              async () =>
                              {
                                  if (await EditSource(d))
                                      await back();
                              },
                              "main", "write"));
            win = Dialog(old ? "历史原件" : "原始资料", body, 765, 812, actions);
            Present(win);
            if (rerender)
                await Source(id);
        }
        private async Task<bool> EditSource(J doc)
        {
            var name = Input(doc.S("title"));
            var source = Input(doc.S("source"));
            var origin = Input(doc.S("origin"));
            var independent = Input(doc.S("independent"));
            independent.MaxLength = 240;
            var text = Input(doc.S("text"), 130);
            var tags = Input(doc.S("tags"));
            var memo = Input(doc.S("memo"), 70);
            var date = Input(doc.S("date"));
            var until = Input(doc.S("until"));
            var nature = Pick(doc.Strings("natures"), doc.S("nature"));
            var check = Pick(doc.Strings("checks"), doc.S("check"));
            var target = Choices(doc.Rows("entities"), doc.S("target"), "保留原归属或自动判断");
            var localOnly = Check("禁止语言模型读取这份正文，包括以后的跨资料研判", doc.B("localOnly"));
            var review = Check("我已逐项核对原文，一并确认所有仍有效的观测");
            var body =
                V(Field("标题", name), Field("正文", text, "修订正文会保留旧版本，新提取结果需要重新核实。"),
                  Col("* *", RightGap(Field("来源", source)), Field("来源链标识", origin)),
                  Field("独立核实经过 · 仅排除疑似转载，修订原文或归属后重填", independent),
                  Col("* *", RightGap(Field("资料日期", date)), Field("有效至", until)),
                  Col("* *", RightGap(Field("内容性质", nature)), Field("原件核实状态", check)),
                  Below(review, 6), Below(localOnly), Field("自定义标签 · 用顿号或逗号分隔", tags),
                  Field("关联对象", target), Field("备注", memo));
            return await SaveForm("编辑资料", body, "保存更改", "editDoc",
                                  () =>
                                  {
                                      var values = new J { { "id", doc.S("id") },
                                                           { "title", name.Text },
                                                           { "text", text.Text },
                                                           { "date", date.Text },
                                                           { "until", until.Text },
                                                           { "nature", nature.Text },
                                                           { "check", check.Text },
                                                           { "source", source.Text },
                                                           { "origin", origin.Text },
                                                           { "independent", independent.Text },
                                                           { "memo", memo.Text },
                                                           { "tags", tags.Text },
                                                           { "verifyAll", review.IsChecked == true },
                                                           { "localOnly", localOnly.IsChecked == true } };
                                      if (Selected(target) != "")
                                          values["target"] = Selected(target);
                                      return values;
                                  },
                                  658, 805);
        }
        private async Task<bool> Observation(J d, J c)
        {
            bool add = c == null;
            c = c ?? new J();
            var name = Choices(d.Rows("entities"), c.S("target"), "选择对象");
            var metric = Choices(d.Rows("keys"), c.S("key"), "选择指标");
            var condition = Choices(d.Rows("plans"), c.S("condition"), "现状读数");
            var value = Input(c.S("value"));
            var date = Input(c.S("observedOn"));
            var until = Input(c.S("until"));
            var quote = Input(c.S("quote"), 84);
            var valid = Check("这条观测仍然有效", add || c.B("active"));
            var tree = Check("此读数明确适用于所属下级对象", c.B("tree"));
            var check = Pick(d.Strings("checks"), add ? "待核实" : c.S("check"));
            var body =
                V(Below(Copy(d.S("title"))), Field("观测对象", name),
                  add ? (FrameworkElement)Field("评价指标", metric)
                      : Below(Text(c.S("label") + "（" + c.S("unit") + "）", 15, Dark, true)),
                  Col("* *", RightGap(Field("数值", value)), Field("核实状态", check)),
                  Col("* *", RightGap(Field("发生日 · 留空随原件", date)), Field("有效至 · 留空随原件", until)),
                  Field("规划前提", condition, "选择规划后，此项仅在启用该规划的情景中使用。"),
                  Field("原文依据", quote), Below(valid, 6), Below(tree));
            return await SaveForm(add ? "补充观测" : "复核观测", body, "保存观测", "observation",
                                  () =>
                                  {
                                      var v = new J { { "id", d.S("id") },
                                                      { "target", Selected(name) },
                                                      { "index", add ? -1 : c.N("index") },
                                                      { "value", value.Text },
                                                      { "observedOn", date.Text },
                                                      { "until", until.Text },
                                                      { "check", check.Text },
                                                      { "condition", Selected(condition) },
                                                      { "tree", tree.IsChecked == true },
                                                      { "active", valid.IsChecked == true },
                                                      { "quote", quote.Text } };
                                      if (add)
                                          v["key"] = Selected(metric);
                                      return v;
                                  },
                                  570, 705);
        }
    }
}
