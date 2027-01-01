using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private string studyFilter = "按变量合并", studyQuery = "";

        private static FrameworkElement StudyCount(string title, string amount, string caption)
        {
            return V(Below(Text(title, 12, Muted), 5), Below(Text(amount, 22, Dark, true), 4),
                     Copy(caption, 11.5, Muted));
        }
        private static string StudyTone(string state)
        {
            return state == "支持复现" ? "jade" : state == "反向或变差" ? "gold" : "grey";
        }

        private static FrameworkElement StudyCell(J x)
        {
            var test = x.B("missing");
            return Box(V(Below(Text(x.S("condition"), 12.5, Dark, true, true), 6),
                         Below(Col("54 *", Text("发现", 12, Muted), Text(x.S("refText"), 12, Dark)), 4),
                         Below(ScaleBar(x.D("refBar"), x.D("refBar"), "#9BA7BE"), 6),
                         Below(Col("54 *", Text("留出", 12, Main),
                                   Text(x.S("testText"), 12, test ? Muted : Main, true)),
                               4),
                         ScaleBar(x.D("testBar"), x.D("testBar"), Main)),
                       "#F5F7FB", 12, 8, Clear);
        }

        private static FrameworkElement StudyChart(J chart, bool after)
        {
            var cells = chart.Rows("cells").ToList();
            var panel = V(
                Below(Col("* a", Text((after ? "后期复查  ·  " : "") + chart.S("title"), 14, Dark, true, true),
                          Text(chart.S("legend"), 11.5, Muted)),
                      8));
            for (int i = 0; i + 1 < cells.Count; i += 2)
                panel.Children.Add(
                    Below(Col("* *", RightGap(StudyCell(cells[i]), 8), StudyCell(cells[i + 1])), 8));
            return panel;
        }

        private async Task<FrameworkElement> Hypotheses()
        {
            if (!session.SupportsHypotheses)
                return Box(V(Below(Text("当前分析服务尚未提供假设验证", 16, Dark, true, true), 12),
                             Below(Copy("请在服务器更新配套的分析服务。当前空间的其他功能仍可使用，桌面不会把" +
                                        "远程资料复制到本机运算。",
                                        14, Muted),
                                   12),
                             Btn("回到认知总览", () => Explore("总览"), "link", "right")),
                           Pale, 20, 12);
            var data = await session.Read("hypotheses",
                                          new { filter = studyFilter, offset = pageOffset, q = studyQuery });
            var counts = data.Obj("stats");
            var figures = Col("* * * *", StudyCount("发现组", counts.S("train"), "提取条件和参考值"),
                              StudyCount("留出组", counts.S("test"), "复核原判断"),
                              StudyCount("复现的数值关系", counts.S("structures"), "按变量组合去重"),
                              StudyCount("AI 反查", counts.S("aiSearches"), "另查引用外的线索"));
            var meta = V(
                Heading("这些联系经得起复核吗？",
                        Btn("检验范围",
                            async () =>
                            {
                                Inspect("证据与检验范围",
                                        V(Heading("有效资料"), Below(Copy(data.S("reach"), 14, Dark), 19),
                                          Heading("筛选与限额"), Below(Copy(data.S("coverage"), 14, Dark), 19),
                                          Heading("怎样理解通过"), Copy(data.S("caution"), 14, Dark)),
                                        660, 630);
                                await Done();
                            },
                            "link", "doc"),
                        "留出检验 " + counts.S("confirmed") + " / " + counts.S("tested") +
                            " 项复现，含共现与不同方向。可看条件对照 " + data.S("canTry") + " 项。" +
                            (data.B("grouped") ? "同一组量只展示一条，展开可看其他方向。" : "")),
                MarginOf(figures, 0, 4));
            var options = Pick(data.Strings("options"), studyFilter);
            options.SelectionChanged += async (o, e) =>
            {
                try
                {
                    studyFilter = (string)options.SelectedItem ?? "全部";
                    await JumpMind(0);
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            var q = Input(studyQuery);
            Func<Task> find = () =>
            {
                studyQuery = q.Text.Trim();
                return JumpMind(0);
            };
            q.KeyDown += async (o, e) =>
            {
                if (e.Key != Key.Enter)
                    return;
                try
                {
                    await find();
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            var panel = V(Below(Box(meta), 15), Below(Col("150 * a a", RightGap(options), RightGap(q),
                                                          RightGap(Btn("搜索", find, "quiet", "search")),
                                                          Text(data.S("range"), 12, Muted)),
                                                      13));
            foreach (var option in data.Rows("tradeoffs"))
            {
                var content = V(Below(Copy(option.S("explanation"), 12.5, Muted), 12));
                foreach (var scenario in option.Rows("scenarios"))
                {
                    content.Children.Add(Below(Text(scenario.S("direction"), 14, Main, true, true), 6));
                    content.Children.Add(
                        Below(Copy(scenario.S("summary") + scenario.S("description"), 13, Dark), 7));
                    var samples = V();
                    foreach (var r in scenario.Rows("examples"))
                    {
                        samples.Children.Add(Below(Text(r.S("name"), 13, Dark, true, true), 5));
                        samples.Children.Add(Below(Copy(r.S("formula"), 12.5, Muted), 5));
                        foreach (var cite in r.Rows("refs"))
                            samples.Children.Add(Reference(cite));
                    }
                    content.Children.Add(Below(
                        new Expander { Header = "查看算式与原文", Content = MarginOf(samples, 12, 10) }, 12));
                }
                panel.Children.Add(Below(Box(V(Below(Text(option.S("title"), 15, Dark, true, true), 6),
                                               Below(Copy(option.S("scope"), 12.5, Muted), 8),
                                               new Expander { Header = "两种偏好下，首位何时改变？",
                                                              Content = MarginOf(content, 10, 10) }),
                                             White, 15, 10),
                                         12));
            }
            if (data.N("otherOptions") > 0)
                panel.Children.Add(
                    Below(Copy("另有 " + data.S("otherOptions") + " 项待确认方向，仅展示覆盖较多的前三项。", 12,
                               Muted),
                          10));
            if (counts.N("acceptedNumeric") == 0 && studyQuery == "" &&
                (studyFilter == "全部" || studyFilter == "按变量合并"))
                panel.Children.Add(Below(Box(V(Below(Text("为什么还不能按条件评分？", 14, Dark, true), 5),
                                               Below(Copy(data.S("nextCheck"), 13, Muted), 9),
                                               Btn("查看指标", () => Explore("指标"), "link", "right")),
                                             Pale, 15, 10, Clear),
                                         12));
            foreach (var r in data.Rows("rows"))
            {
                var item = r;
                var tag = H(RightGap(Badge(item.S("kind"), "blue"), 7),
                            Badge(item.S("state"), StudyTone(item.S("state"))));
                var title = V(Below(tag, 8), Below(Text(item.S("title"), 15, Dark, true, true), 5),
                              Copy(item.S("summary"), 12.5, Muted));
                if (item.S("related").Length > 0)
                    title.Children.Add(MarginOf(Copy(item.S("related"), 12, Main), 0, 4));
                var right =
                    V(Below(Text(item.S("change"), 15, item.S("state") == "反向或变差" ? Gold : Main, true), 6),
                      Text(item.B("scoreable") ? "查看条件试算  →" : "查看依据  →", 12, Muted));
                var link = Hit(Col("* a", RightGap(title, 18), right), () => Hypothesis(item.S("key")), 19, 15);
                panel.Children.Add(Below(Box(link, White, 0, 12), 10));
            }
            if (!data.Rows("rows").Any() &&
                ((studyFilter != "全部" && studyFilter != "按变量合并") || studyQuery != ""))
                panel.Children.Add(Below(Note(studyFilter == "全部" && studyQuery == ""
                                                  ? data.S("message")
                                                  : "没有匹配项。请切换范围或清空搜索。")));
            var pager = Pager(data, JumpMind);
            if (pager != null)
                panel.Children.Add(pager);
            panel.Children.Add(
                MarginOf(Copy("检验只描述本批资料。条件试算不改变决策台分数与家庭规则。", 12), 0, 9));
            return panel;
        }

        private async Task Hypothesis(string key, string evidence = "重点", int at = 0)
        {
            var result =
                (await session.Read("hypotheses", new { key = key, evidence = evidence, evidenceAt = at }))
                    .Obj("detail");
            if (result.Count == 0)
            {
                Toast("资料或研判已变化，请刷新假设列表。");
                return;
            }
            var item = result.Obj("card");
            Window win = null;
            var body = V(Below(H(RightGap(Badge(item.S("kind"), "blue")),
                                 Badge(item.S("state"), StudyTone(item.S("state"))))),
                         Below(Text(item.S("title"), 19, Dark, true, true)));
            var chart = result.Obj("chart");
            if (chart.Count > 0)
            {
                body.Children.Add(Below(
                    Col("a *",
                        RightGap(Text(result.B("after") ? "后期复查" : item.S("change"), 17, Main, true), 14),
                        Copy(result.B("after") ? item.S("timeProof") : item.S("summary"), 13, Dark)),
                    12));
                body.Children.Add(Below(StudyChart(chart, result.B("after")), 4));
                var logic =
                    V(Below(Copy(item.S("lead"), 13, Dark), 9), Below(Copy(item.S("method"), 13, Dark), 9),
                      Below(Copy(item.S("proof"), 12.5, Muted), 9), Copy(item.S("warning"), 13, Dark));
                body.Children.Add(Below(Copy(item.S("reason"), 13, Dark), 8));
                if (!result.B("after") && item.S("timeProof").Length > 0)
                {
                    body.Children.Add(
                        Below(new Expander { Header = "换到后期，还成立吗？",
                                             Content = MarginOf(Copy(item.S("timeProof"), 13, Dark), 12, 10),
                                             Foreground = Ink(Main) },
                              8));
                }
                body.Children.Add(
                    Below(new Expander { Header = "查看分组、误差和限制", Content = MarginOf(logic, 12, 10),
                                         Foreground = Ink(Main) },
                          14));
            }
            else
            {
                body.Children.Add(Below(Copy(item.S("lead"), 14, Dark), 13));
                body.Children.Add(
                    Below(Box(V(Below(Text(item.S("change"), 18, Main, true), 6),
                                Below(Copy(item.S("summary"), 13, Dark), 5), Copy(item.S("method"), 13, Dark)),
                              Pale, 15, 11, Clear)));
                body.Children.Add(Below(Copy(item.S("proof"), 12.5, Muted), 10));
                body.Children.Add(Below(Copy(item.S("reason"), 14, Dark), 10));
                body.Children.Add(Below(Note(item.S("warning")), 18));
            }
            if (item.B("scoreable"))
                body.Children.Add(Below(Heading(item.S("metric"),
                                                Btn("比较分数", () => ConditionalScores(key), "main", "right"),
                                                "只使用已有观测。对照同一组内的实际位置，检查哪些选择会换位。"),
                                        13));
            if (result.Rows("alternatives").Any())
            {
                var list = V();
                foreach (var other in result.Rows("alternatives"))
                {
                    var alternative = other;
                    var jump = Hit(Col("* a", RightGap(Text(other.S("title"), 13, Dark, false, true), 10),
                                       Text(other.S("state") + "  ·  " + other.S("change"), 12,
                                            other.B("paused") ? Gold : Main)),
                                   async () =>
                                   {
                                       win.Close();
                                       await Hypothesis(alternative.S("key"));
                                   },
                                   8, 9);
                    list.Children.Add(Below(jump, 4));
                }
                body.Children.Add(Below(new Expander { Header = result.S("related") + "  查看其他方向和时段",
                                                       Foreground = Ink(Main), Content = MarginOf(list, 0, 8) },
                                        12));
            }
            if (result.S("family") == "numeric" || result.S("family") == "overlap")
            {
                var tabs = H();
                var choices = result.S("family") == "overlap"
                                  ? new[] { "重点", "留出组", "支持", "反例", "发现组" }
                                  : item.B("laterCases")
                                  ? new[] { "重点", "支持", "反例", "相同", "后期反例", "后期支持" }
                                  : new[] { "重点", "支持", "反例", "相同" };
                foreach (var mode in choices)
                {
                    var pick = mode;
                    tabs.Children.Add(RightGap(Btn(pick,
                                                   async () =>
                                                   {
                                                       win.Close();
                                                       await Hypothesis(key, pick);
                                                   },
                                                   pick == evidence ? "on" : "off"),
                                               5));
                }
                body.Children.Add(Below(tabs));
            }
            else
                body.Children.Add(Heading("回到原文"));
            var page = result.Obj("evidence");
            foreach (var r in page.Rows("rows"))
            {
                var label = r.S("role");
                body.Children.Add(
                    Below(H(RightGap(Badge(label, label == "反例" || label == "否定线索" || label == "同日冲突"
                                                      ? "gold"
                                                      : "blue")),
                            Text(r.S("name"), 13, Dark, true)),
                          6));
                body.Children.Add(Below(Copy(r.S("detail"), 13), 8));
                foreach (var cite in r.Rows("refs"))
                    body.Children.Add(Reference(cite));
            }
            if (!page.Rows("rows").Any())
                body.Children.Add(Note("本类暂时没有可展示的对照原句。"));
            var pager = Pager(page, async n =>
                                    {
                                        win.Close();
                                        await Hypothesis(key, evidence, n);
                                    });
            win = Dialog("假设验证   ·   " + page.S("range"), body, 774, 812, pager as FrameworkElement);
            Present(win);
        }

        private async Task ConditionalScores(string key, string direction = "先调查", int at = 0,
                                             string query = "", bool compare = false)
        {
            var data = (await session.Read("hypotheses", new { key = key, direction = direction, scoreAt = at,
                                                               q = query, compare = compare }))
                           .Obj("detail");
            if (data.Count == 0)
            {
                Toast("当前资料已变化，请重新查看假设。");
                return;
            }
            var trial = data.Obj("trial");
            if (trial.Count == 0)
                return;
            var counts = trial.Obj("totals");
            Window win = null;
            var modes = H();
            foreach (var raw in new[] { "先调查", "越低越好", "越高越好" })
            {
                var m = raw;
                modes.Children.Add(RightGap(Btn(m == "先调查" ? "按已有依据" : "假设" + m,
                                                async () =>
                                                {
                                                    win.Close();
                                                    await ConditionalScores(key, m, 0, query, false);
                                                },
                                                m == direction ? "on" : "off"),
                                            5));
            }
            var body = V(Below(Text(data.Obj("card").S("metric"), 18, Dark, true, true)), Below(modes),
                         Below(Copy(trial.S("direction") + "   ·   " + trial.S("origin"), 13, Dark)),
                         Below(Note(trial.S("scope")), 12));
            if (trial.S("hold") != "")
                body.Children.Add(Below(Note(trial.S("hold"), "gold")));
            else
            {
                body.Children.Add(Below(Copy("可比较 " + trial.S("count") + "   /   门槛未通过 " +
                                                 counts.S("blocked") + "   /   读数不齐 " +
                                                 counts.S("missing") + "   /   超出范围 " + counts.S("outside"),
                                             12.5)));
                body.Children.Add(
                    Below(Col("* a", RightGap(Copy(trial.S("impact"), 13, Main)),
                              trial.N("replaceable") < 2 ? null
                                                         : Btn(compare ? "查看单项" : "试算综合分",
                                                               async () =>
                                                               {
                                                                   win.Close();
                                                                   await ConditionalScores(key, direction, 0,
                                                                                           query, !compare);
                                                               },
                                                               "quiet")),
                          10));
                var box = Input(query);
                body.Children.Add(Below(Col("* a", RightGap(box),
                                            Btn("查找对象",
                                                async () =>
                                                {
                                                    win.Close();
                                                    await ConditionalScores(key, direction, 0, box.Text.Trim(),
                                                                            compare);
                                                },
                                                "quiet")),
                                        10));
                body.Children.Add(Below(Text(compare ? "原综合分 → 替换后综合分          点击查看计算式与原句"
                                                     : "全组分 → 同条件分          点击查看计算式与原句",
                                             12, Muted),
                                        8));
                foreach (var r in trial.Rows("rows"))
                {
                    var row = r;
                    var item = V(Below(Col("* a", RightGap(Text(row.S("name"), 14, Dark, true, true)),
                                           Text(row.S("score"), 14, Main, true)),
                                       6),
                                 Below(Copy(row.S("reading") + "   ·   " + row.S("movement"), 12.5), 7),
                                 Below(ScaleBar(row.D("barBefore"), row.D("barBefore"), "#A8B1C9"), 4),
                                 ScaleBar(row.D("barAfter"), row.D("barAfter"), Main));
                    body.Children.Add(Below(
                        Hit(item,
                            async () =>
                            {
                                var view =
                                    V(Heading(row.S("name")), Below(Copy(row.S("reading"), 14, Dark)),
                                      Below(Note(row.S("explain"))),
                                      row.S("change") == "" ? null : Below(Copy(row.S("change"), 13, Dark)),
                                      Heading("原始读数   ·   " + row.S("split") + "组"));
                                foreach (var cite in row.Rows("refs"))
                                    view.Children.Add(Reference(cite));
                                Inspect("分数依据", view, 660, 700);
                                await Done();
                            },
                            15, 12, Paper),
                        9));
                }
                if (!trial.Rows("rows").Any())
                    body.Children.Add(Note("查不到匹配的对象。"));
            }
            var pager = Pager(trial, async n =>
                                     {
                                         win.Close();
                                         await ConditionalScores(key, direction, n, query, compare);
                                     });
            win = Dialog("条件试算    " + trial.S("range"), body, 750, 806, pager as FrameworkElement);
            Present(win);
        }
    }
}
